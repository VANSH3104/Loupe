use crate::timeline::Timeline;
use schemars::JsonSchema;
use serde::de::DeserializeOwned;
use serde_json::Value;

pub struct Inverse {
    pub description: String,
    undo_fn: Box<dyn FnOnce(&mut Timeline) -> Result<(), String> + Send + 'static>,
}

impl Inverse {
    pub fn new<F>(description: impl Into<String>, f: F) -> Self
    where
        F: FnOnce(&mut Timeline) -> Result<(), String> + Send + 'static,
    {
        Self {
            description: description.into(),
            undo_fn: Box::new(f),
        }
    }

    pub fn undo(self, tl: &mut Timeline) -> Result<(), String> {
        (self.undo_fn)(tl)
    }
}

pub trait Operation: 'static + Send + Sync {
    type Args: DeserializeOwned + JsonSchema;

    const NAME: &'static str;
    const DESCRIPTION: &'static str;
    const EXAMPLE: &'static str;

    fn validate(tl: &Timeline, a: &Self::Args) -> Result<(), String>;
    fn apply(tl: &mut Timeline, a: Self::Args) -> Result<Inverse, String>;
}

pub struct OperationEntry {
    pub name: &'static str,
    pub description: &'static str,
    pub example: &'static str,
    pub schema_fn: fn() -> Value,
    pub validate_fn: fn(&Timeline, &Value) -> Result<(), String>,
    pub apply_fn: fn(&mut Timeline, Value) -> Result<Inverse, String>,
}

inventory::collect!(OperationEntry);

impl OperationEntry {
    pub fn all() -> impl Iterator<Item = &'static OperationEntry> {
        inventory::iter::<OperationEntry>.into_iter()
    }

    pub fn find(name: &str) -> Option<&'static OperationEntry> {
        inventory::iter::<OperationEntry>.into_iter().find(|op| op.name == name)
    }
}

#[macro_export]
macro_rules! register_op {
    ($op:ident) => {
        inventory::submit! {
            $crate::op::OperationEntry {
                name: <$op as $crate::op::Operation>::NAME,
                description: <$op as $crate::op::Operation>::DESCRIPTION,
                example: <$op as $crate::op::Operation>::EXAMPLE,
                schema_fn: || {
                    let schema = schemars::schema_for!(<$op as $crate::op::Operation>::Args);
                    serde_json::to_value(&schema).unwrap_or(serde_json::Value::Null)
                },
                validate_fn: |tl, val| {
                    let args: <$op as $crate::op::Operation>::Args = serde_json::from_value(val.clone())
                        .map_err(|e| format!("Invalid arguments for '{}': {}", <$op as $crate::op::Operation>::NAME, e))?;
                    <$op as $crate::op::Operation>::validate(tl, &args)
                },
                apply_fn: |tl, val| {
                    let args: <$op as $crate::op::Operation>::Args = serde_json::from_value(val)
                        .map_err(|e| format!("Invalid arguments for '{}': {}", <$op as $crate::op::Operation>::NAME, e))?;
                    <$op as $crate::op::Operation>::apply(tl, args)
                },
            }
        }
    };
}
