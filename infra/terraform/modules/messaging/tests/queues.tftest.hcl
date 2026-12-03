// R02-M: static messaging posture (redrive/retention). Plan-only, no credentials.
mock_provider "aws" {}

variables {
  project     = "hs"
  environment = "staging"
}

// The redrive target ARN is computed (unknown under mocks), so the DLQ ARN
// is pinned via a plan-time override; the assertion still verifies the real
// redrive_policy expression shape: correct target key and maxReceiveCount.
// The static source checker additionally verifies the source references the
// domain DLQ resource (not a hardcoded ARN).
override_resource {
  target = aws_sqs_queue.domain_dlq
  values = {
    arn = "arn:aws:sqs:us-east-1:000000000000:hs-staging-domain-jobs-dlq"
  }
  override_during = plan
}

run "domain_queue_has_redrive_with_max_receive_count_5" {
  command = plan

  assert {
    condition     = can(regex("maxReceiveCount[^0-9]*5", aws_sqs_queue.domain_jobs.redrive_policy))
    error_message = "domain-jobs queue must redrive to its DLQ with maxReceiveCount=5"
  }

  assert {
    condition     = can(regex("hs-staging-domain-jobs-dlq", aws_sqs_queue.domain_jobs.redrive_policy))
    error_message = "domain-jobs redrive target must be the domain DLQ"
  }
}

run "retention_and_polling_match_spec" {
  command = plan

  assert {
    condition     = aws_sqs_queue.domain_jobs.visibility_timeout_seconds == 120
    error_message = "domain-jobs visibility timeout must be 120s"
  }

  assert {
    condition     = aws_sqs_queue.domain_jobs.message_retention_seconds == 345600
    error_message = "source queues must retain messages for four days (345600s)"
  }

  assert {
    condition     = aws_sqs_queue.domain_dlq.message_retention_seconds == 1209600
    error_message = "DLQs must retain messages for 14 days (1209600s)"
  }

  assert {
    condition     = aws_sqs_queue.domain_jobs.receive_wait_time_seconds == 20
    error_message = "domain-jobs must use 20s long polling"
  }
}

run "queue_names_are_environment_separated" {
  command = plan

  assert {
    condition     = can(regex("^hs-staging-", aws_sqs_queue.domain_jobs.name))
    error_message = "queue names must embed project and environment"
  }
}
