use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtyDataEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtyExitEvent {
    pub session_id: String,
    pub code: i32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtySessionInfo {
    pub session_id: String,
    pub cwd: String,
    pub command: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CliCheckResult {
    pub agent_id: String,
    pub binary: String,
    pub installed: bool,
    pub resolved_path: Option<String>,
    pub version: Option<String>,
    pub authenticated: bool,
    pub auth_detail: String,
    pub error: Option<String>,
}

struct ActivePtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, ActivePtySession>>>,
}

impl Default for PtyManager {
    fn default() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

impl PtyManager {
    pub fn kill_session(&self, session_id: &str) -> Result<(), String> {
        let mut guard = self.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(mut sess) = guard.remove(session_id) {
            let _ = sess.child.kill();
            let _ = sess.child.wait();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        if let Ok(mut guard) = self.sessions.lock() {
            for (_, mut sess) in guard.drain() {
                let _ = sess.child.kill();
                let _ = sess.child.wait();
            }
        }
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), String> {
        let mut guard = self.sessions.lock().map_err(|e| e.to_string())?;
        let sess = guard
            .get_mut(session_id)
            .ok_or_else(|| format!("PTY session '{}' is not active", session_id))?;
        sess.writer
            .write_all(data.as_bytes())
            .map_err(|e| e.to_string())?;
        sess.writer.flush().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self.sessions.lock().map_err(|e| e.to_string())?;
        let sess = guard
            .get(session_id)
            .ok_or_else(|| format!("PTY session '{}' is not active", session_id))?;
        sess.master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn(
        &self,
        app: AppHandle,
        session_id: String,
        cwd: PathBuf,
        command: String,
        args: Vec<String>,
        cols: u16,
        rows: u16,
        extra_env: HashMap<String, String>,
    ) -> Result<PtySessionInfo, String> {
        self.kill_session(&session_id)?;

        if !cwd.is_dir() {
            std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;
        }

        let resolved_bin = resolve_cli_binary(&command).unwrap_or_else(|| command.clone());
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to allocate PTY: {}", e))?;

        let mut cmd = CommandBuilder::new(&resolved_bin);
        for arg in &args {
            cmd.arg(arg);
        }
        cmd.cwd(&cwd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        if let Some(augmented_path) = build_augmented_path() {
            cmd.env("PATH", augmented_path);
        }
        for (k, v) in extra_env {
            cmd.env(k, v);
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to start '{}': {}", resolved_bin, e))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {}", e))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to acquire PTY writer: {}", e))?;

        {
            let mut guard = self.sessions.lock().map_err(|e| e.to_string())?;
            guard.insert(
                session_id.clone(),
                ActivePtySession {
                    master: pair.master,
                    writer,
                    child,
                },
            );
        }

        let sid = session_id.clone();
        let sessions_ref = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let text = String::from_utf8_lossy(&buf[..n]).to_string();
                        let _ = app.emit(
                            "agent-pty-data",
                            PtyDataEvent {
                                session_id: sid.clone(),
                                data: text,
                            },
                        );
                    }
                    Err(_) => break,
                }
            }

            let exit_code = if let Ok(mut guard) = sessions_ref.lock() {
                if let Some(mut sess) = guard.remove(&sid) {
                    sess.child
                        .wait()
                        .map(|s| s.exit_code() as i32)
                        .unwrap_or(-1)
                } else {
                    0
                }
            } else {
                -1
            };

            let _ = app.emit(
                "agent-pty-exit",
                PtyExitEvent {
                    session_id: sid,
                    code: exit_code,
                },
            );
        });

        Ok(PtySessionInfo {
            session_id,
            cwd: cwd.to_string_lossy().to_string(),
            command: resolved_bin,
        })
    }
}

fn user_home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub fn build_augmented_path() -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    if let Some(existing) = std::env::var_os("PATH") {
        parts.push(existing.to_string_lossy().to_string());
    }
    #[cfg(unix)]
    {
        if let Some(home) = user_home_dir() {
            for rel in [".local/bin", ".npm-global/bin", ".bun/bin", ".cargo/bin"] {
                let p = home.join(rel);
                if p.is_dir() {
                    parts.push(p.to_string_lossy().to_string());
                }
            }
        }
        for sys in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
            if Path::new(sys).is_dir() {
                parts.push(sys.to_string());
            }
        }
        return Some(parts.join(":"));
    }
    #[cfg(windows)]
    {
        if let Some(home) = user_home_dir() {
            for rel in [
                "AppData\\Roaming\\npm",
                "AppData\\Local\\Programs",
                ".local\\bin",
            ] {
                let p = home.join(rel);
                if p.is_dir() {
                    parts.push(p.to_string_lossy().to_string());
                }
            }
        }
        return Some(parts.join(";"));
    }
}

pub fn resolve_cli_binary(binary: &str) -> Option<String> {
    let trimmed = binary.trim();
    if trimmed.is_empty() {
        return None;
    }
    let direct = Path::new(trimmed);
    if direct.is_absolute() && direct.is_file() {
        return Some(trimmed.to_string());
    }

    #[cfg(unix)]
    let lookup_cmd = "which";
    #[cfg(windows)]
    let lookup_cmd = "where";

    let mut cmd = Command::new(lookup_cmd);
    cmd.arg(trimmed);
    if let Some(path_env) = build_augmented_path() {
        cmd.env("PATH", path_env);
    }
    if let Ok(out) = cmd.output()
        && out.status.success()
    {
        let stdout = String::from_utf8_lossy(&out.stdout);
        if let Some(first_line) = stdout.lines().map(str::trim).find(|l| !l.is_empty()) {
            return Some(first_line.to_string());
        }
    }
    None
}

fn check_auth_status(agent_id: &str) -> (bool, String) {
    let home = user_home_dir();
    match agent_id {
        "claude" => {
            if std::env::var("ANTHROPIC_API_KEY").is_ok() {
                return (true, "ANTHROPIC_API_KEY configured".to_string());
            }
            if let Some(h) = home {
                let claude_dir = h.join(".claude");
                if claude_dir.join(".credentials.json").is_file()
                    || claude_dir.join("settings.json").is_file()
                    || claude_dir.is_dir()
                {
                    return (true, "Claude Code local session detected (~/.claude)".to_string());
                }
            }
            (false, "Run `claude` once to sign in or set ANTHROPIC_API_KEY".to_string())
        }
        "agy" => {
            if std::env::var("GEMINI_API_KEY").is_ok() {
                return (true, "GEMINI_API_KEY configured".to_string());
            }
            if let Some(h) = home {
                let gem_dir = h.join(".gemini");
                if gem_dir.join("antigravity-cli").is_dir() || gem_dir.is_dir() {
                    return (true, "Antigravity CLI profile detected (~/.gemini)".to_string());
                }
            }
            (false, "Run `agy` to authenticate or set GEMINI_API_KEY".to_string())
        }
        "opencode" => {
            if std::env::var("OPENAI_API_KEY").is_ok()
                || std::env::var("ANTHROPIC_API_KEY").is_ok()
                || std::env::var("GEMINI_API_KEY").is_ok()
            {
                return (true, "Provider API key environment variable detected".to_string());
            }
            if let Some(h) = home
                && (h.join(".local/share/opencode").is_dir() || h.join(".config/opencode").is_dir())
            {
                return (true, "OpenCode local configuration detected".to_string());
            }
            (false, "Run `opencode` to configure a provider".to_string())
        }
        _ => (true, "Custom CLI command".to_string()),
    }
}

pub fn inspect_agent_cli(agent_id: &str, custom_command: Option<&str>) -> CliCheckResult {
    let binary = match agent_id {
        "claude" => "claude".to_string(),
        "agy" => "agy".to_string(),
        "opencode" => "opencode".to_string(),
        _ => custom_command
            .and_then(|c| c.split_whitespace().next())
            .unwrap_or("")
            .to_string(),
    };

    if binary.is_empty() {
        return CliCheckResult {
            agent_id: agent_id.to_string(),
            binary,
            installed: false,
            resolved_path: None,
            version: None,
            authenticated: false,
            auth_detail: "No custom CLI command specified".to_string(),
            error: Some("Specify a CLI binary or command".to_string()),
        };
    }

    let resolved = resolve_cli_binary(&binary);
    if resolved.is_none() {
        return CliCheckResult {
            agent_id: agent_id.to_string(),
            binary: binary.clone(),
            installed: false,
            resolved_path: None,
            version: None,
            authenticated: false,
            auth_detail: format!("'{}' not found in PATH", binary),
            error: Some(format!("Binary '{}' not found on PATH", binary)),
        };
    }

    let resolved_path = resolved.unwrap();
    let mut ver_cmd = Command::new(&resolved_path);
    ver_cmd.arg("--version");
    if let Some(path_env) = build_augmented_path() {
        ver_cmd.env("PATH", path_env);
    }
    let version = ver_cmd.output().ok().and_then(|out| {
        if out.status.success() {
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .map(|s| s.trim().to_string())
        } else {
            None
        }
    });

    let (authenticated, auth_detail) = check_auth_status(agent_id);
    CliCheckResult {
        agent_id: agent_id.to_string(),
        binary,
        installed: true,
        resolved_path: Some(resolved_path),
        version,
        authenticated,
        auth_detail,
        error: None,
    }
}
