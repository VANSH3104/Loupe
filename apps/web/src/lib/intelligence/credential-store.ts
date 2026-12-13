import { isDesktopApp } from "@/lib/platform";

export type CredentialStorageBackend = "os_keychain" | "session_memory";

export interface CredentialStore {
  backend: CredentialStorageBackend;
  setCredential(provider: string, apiKey: string): Promise<boolean>;
  getCredential(provider: string): Promise<string | null>;
  deleteCredential(provider: string): Promise<boolean>;
}

/**
 * Creates a credential store separated by runtime:
 * - Tauri Desktop: stores secrets in OS Keychain (macOS Keychain via Tauri IPC),
 *   never writing plaintext API keys to localStorage or frontend bundles.
 * - Web Browser: keeps secrets strictly in ephemeral session memory (never localStorage),
 *   acknowledging that browser-side storage cannot defend against active XSS.
 */
export function createCredentialStore(options: {
  isDesktop?: () => boolean;
  tauriInvoke?: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;
} = {}): CredentialStore {
  const checkDesktop = options.isDesktop ?? isDesktopApp;
  const sessionMap = new Map<string, string>();

  const invokeTauri =
    options.tauriInvoke ??
    (async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<T>(cmd, args);
    });

  const useDesktop = checkDesktop();

  return {
    backend: useDesktop ? "os_keychain" : "session_memory",

    async setCredential(provider: string, apiKey: string): Promise<boolean> {
      const cleanProvider = provider.trim();
      const cleanKey = apiKey.trim();
      if (!cleanProvider || !cleanKey) return false;

      if (useDesktop) {
        try {
          return await invokeTauri<boolean>("store_provider_credential", {
            provider: cleanProvider,
            apiKey: cleanKey,
          });
        } catch {
          // Explicit session-memory fallback if OS keychain CLI fails
          sessionMap.set(cleanProvider, cleanKey);
          return true;
        }
      }

      sessionMap.set(cleanProvider, cleanKey);
      return true;
    },

    async getCredential(provider: string): Promise<string | null> {
      const cleanProvider = provider.trim();
      if (!cleanProvider) return null;

      if (useDesktop) {
        try {
          const val = await invokeTauri<string | null>("load_provider_credential", {
            provider: cleanProvider,
          });
          if (val) return val;
        } catch {
          // Fallback to session memory
        }
      }

      return sessionMap.get(cleanProvider) ?? null;
    },

    async deleteCredential(provider: string): Promise<boolean> {
      const cleanProvider = provider.trim();
      sessionMap.delete(cleanProvider);

      if (useDesktop) {
        try {
          return await invokeTauri<boolean>("delete_provider_credential", {
            provider: cleanProvider,
          });
        } catch {
          return false;
        }
      }

      return true;
    },
  };
}

export const defaultCredentialStore = createCredentialStore();
