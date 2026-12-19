//! One error type with a stable code, the field it concerns and a plain sentence. Thrown to JavaScript as its JSON.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VisualError {
    pub code: &'static str,
    pub field: Option<String>,
    pub message: String,
}

impl VisualError {
    pub fn new(code: &'static str, field: Option<&str>, message: &str) -> Self {
        VisualError {
            code,
            field: field.map(str::to_string),
            message: message.to_string(),
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| String::from("{}"))
    }
}

impl std::fmt::Display for VisualError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for VisualError {}

pub const MALFORMED: &str = "MALFORMED";
