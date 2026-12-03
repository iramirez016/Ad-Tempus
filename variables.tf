variable "project_id" {
  description = "Google Cloud project containing the Firebase web app."
  type        = string
}

variable "firebase_web_app_id" {
  description = "Existing Firebase web app ID to import and read."
  type        = string
}

variable "firebase_web_app_display_name" {
  description = "Exact display name of the existing Firebase web app."
  type        = string
}
