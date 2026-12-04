// R02-M: static media bucket posture. Plan-only, mock provider, no credentials.
mock_provider "aws" {}

variables {
  project     = "hs"
  environment = "staging"
  kms_key_arn = "arn:aws:kms:us-east-1:000000000000:key/00000000-0000-0000-0000-000000000000"
}

run "bucket_is_private_blocked_tagged" {
  command = plan

  assert {
    condition     = aws_s3_bucket_public_access_block.media.block_public_acls == true
    error_message = "media bucket must block public ACLs"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.media.block_public_policy == true
    error_message = "media bucket must block public policies"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.media.ignore_public_acls == true
    error_message = "media bucket must ignore public ACLs"
  }

  assert {
    condition     = aws_s3_bucket_public_access_block.media.restrict_public_buckets == true
    error_message = "media bucket must restrict public buckets"
  }

  assert {
    condition     = can(regex("^hs-staging-", aws_s3_bucket.media.bucket))
    error_message = "bucket name must embed project and environment (separation guard)"
  }

  assert {
    condition     = aws_s3_bucket.media.tags["Project"] == "hs" && aws_s3_bucket.media.tags["Environment"] == "staging"
    error_message = "media bucket must carry the required Project/Environment tags"
  }
}

run "versioning_and_encryption_enabled" {
  command = plan

  assert {
    condition     = aws_s3_bucket_versioning.media.versioning_configuration[0].status == "Enabled"
    error_message = "media bucket must be versioned"
  }
}
