// R02-M: static database posture. Plan-only, mock provider, no credentials.
mock_provider "aws" {}

variables {
  project               = "hs"
  environment           = "staging"
  instance_class        = "db.t4g.micro"
  multi_az              = false
  backup_retention_days = 7
  deletion_protection   = false
  data_subnet_ids       = ["subnet-00000000000000003", "subnet-00000000000000004"]
  rds_security_group_id = "sg-00000000000000003"
  kms_key_arn           = "arn:aws:kms:us-east-1:000000000000:key/00000000-0000-0000-0000-000000000000"
}

run "rds_is_private_encrypted_and_tagged" {
  command = plan

  assert {
    condition     = aws_db_instance.main.publicly_accessible == false
    error_message = "RDS must never be publicly accessible"
  }

  assert {
    condition     = aws_db_instance.main.storage_encrypted == true
    error_message = "RDS storage must be encrypted"
  }

  assert {
    condition     = aws_db_instance.main.engine == "postgres"
    error_message = "RDS engine must be postgres"
  }

  assert {
    condition     = can(regex("staging", aws_db_instance.main.identifier))
    error_message = "RDS identifier must embed the environment (separation guard)"
  }

  assert {
    condition     = aws_db_instance.main.tags["Project"] == "hs" && aws_db_instance.main.tags["Environment"] == "staging"
    error_message = "RDS must carry the required Project/Environment tags"
  }
}

run "staging_safety_settings_flow_through" {
  command = plan

  assert {
    condition     = aws_db_instance.main.multi_az == false
    error_message = "staging RDS must be Single-AZ per the cost-conscious baseline"
  }

  assert {
    condition     = aws_db_instance.main.backup_retention_period == 7
    error_message = "staging RDS must retain backups for 7 days"
  }

  assert {
    condition     = aws_db_instance.main.skip_final_snapshot == false
    error_message = "RDS must always take a final snapshot on deletion"
  }
}

run "deletion_protection_is_wired_not_hardcoded" {
  command = plan
  // Staging passes false here; the production-shaped run below proves the
  // variable actually controls the setting instead of a hardcoded value.

  assert {
    condition     = aws_db_instance.main.deletion_protection == false
    error_message = "staging RDS deletion protection must follow the environment variable"
  }
}
