# Opt-in rollout: collect first, then enable the replacement alert after verifying
# samples. Never disable the existing service-wide alert before this validation.
variable "enable_latency_metrics" {
  type    = bool
  default = false
}
variable "enable_navigation_latency_alert" {
  type    = bool
  default = false
}
variable "latency_notification_channels" {
  type    = list(string)
  default = []
}
locals {
  latency_base_filter = <<-FILTER
    resource.type="cloud_run_revision"
    resource.labels.service_name="feedplug-backend-marketing"
    log_id("run.googleapis.com/requests")
    httpRequest.latency:*
  FILTER
  # GET API calls represent reads/navigation. Internal tasks and health probes
  # must not contaminate the navigation SLI. Writes/AI are observed separately.
  navigation_filter = <<-FILTER
    httpRequest.requestMethod="GET"
    httpRequest.requestUrl =~ "^https?://[^/]+/api/v1/"
    NOT httpRequest.requestUrl =~ "^https?://[^/]+/api/v1/health([/?]|$)"
    NOT httpRequest.requestUrl =~ "^https?://[^/]+/api/v1/[^?]*/internal/"
  FILTER
}
resource "google_logging_metric" "backend_latency" {
  for_each        = var.enable_latency_metrics ? toset(["navigation", "operations"]) : toset([])
  name            = "feedplug_${each.key}_latency_seconds"
  filter          = "${local.latency_base_filter}\n${each.key == "navigation" ? "(${local.navigation_filter})" : "NOT (${local.navigation_filter})"}"
  description     = each.key == "navigation" ? "API GET navigation, excluding health and internal tasks" : "Other backend requests: writes, AI, jobs and health probes; diagnostic only"
  value_extractor = "REGEXP_EXTRACT(httpRequest.latency, \"([0-9.]+)s\")"
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "s"
  }
  bucket_options {
    explicit_buckets {
      bounds = [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 30, 60, 120, 300, 600, 900]
    }
  }
}
resource "google_monitoring_alert_policy" "navigation_latency" {
  count                 = var.enable_latency_metrics && var.enable_navigation_latency_alert ? 1 : 0
  display_name          = "FeedPlug navigation API — p95 > 3 s"
  combiner              = "OR"
  enabled               = true
  notification_channels = var.latency_notification_channels
  conditions {
    display_name = "Lectures API lentes pendant 10 min"
    condition_threshold {
      filter          = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"feedplug-backend-marketing\" AND metric.type=\"logging.googleapis.com/user/${google_logging_metric.backend_latency["navigation"].name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 3
      duration        = "600s"
      # Merge distributions across revisions/status codes BEFORE calculating p95.
      aggregations {
        alignment_period     = "600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
      aggregations {
        alignment_period   = "600s"
        per_series_aligner = "ALIGN_PERCENTILE_95"
      }
      trigger { count = 1 }
    }
  }
  alert_strategy { auto_close = "3600s" }
  documentation {
    mime_type = "text/markdown"
    content   = "Lectures API GET lentes (hors health/internal). Examiner les routes lentes dans Cloud Run. Les écritures, générations IA et tâches sont observées dans feedplug_operations_latency_seconds. Les alertes 5xx et disponibilité restent actives. À faible trafic, interpréter le p95 avec le nombre de requêtes."
  }
  lifecycle {
    precondition {
      condition     = length(var.latency_notification_channels) > 0
      error_message = "Reprendre les canaux de notification existants avant d'activer l'alerte."
    }
  }
}
