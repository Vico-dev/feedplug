# Separate from product-image storage: no public access and automatic deletion.
variable "enable_import_support" {
  type    = bool
  default = false
}
resource "google_storage_bucket" "import_support" {
  count                       = var.enable_import_support ? 1 : 0
  name                        = "${var.project_id}-rejected-imports"
  location                    = "EU"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  lifecycle_rule {
    condition { age = 7 }
    action { type = "Delete" }
  }
}
# Bind only the actual backend runtime service account after reviewing its identity.
variable "import_support_service_account" {
  type    = string
  default = ""
}
resource "google_storage_bucket_iam_member" "import_support_runtime" {
  count  = var.enable_import_support ? 1 : 0
  bucket = google_storage_bucket.import_support[0].name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${var.import_support_service_account}"
  lifecycle {
    precondition {
      condition     = var.import_support_service_account != ""
      error_message = "Specify the backend runtime service account."
    }
  }
}
resource "google_storage_bucket_iam_member" "import_support_metadata" {
  count  = var.enable_import_support ? 1 : 0
  bucket = google_storage_bucket.import_support[0].name
  role   = "roles/storage.legacyBucketReader"
  member = "serviceAccount:${var.import_support_service_account}"
}
