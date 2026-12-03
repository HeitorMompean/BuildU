// R02-M: production-shaped run proves environment wiring (Multi-AZ,
// 14-day backups, deletion protection) instead of hardcoded values.
mock_provider "aws" {}

variables {
  project               = "hs"
  environment           = "production"
  instance_class        = "db.t4g.small"
  multi_az              = true
  backup_retention_days = 14
  deletion_protection   = true
  data_subnet_ids       = ["subnet-00000000000000003", "subnet-00000000000000004"]
  rds_security_group_id = "sg-00000000000000003"
  kms_key_arn           = "arn:aws:kms:us-east-1:000000000000:key/00000000-0000-0000-0000-000000000000"
}

run "production_safety_settings_flow_through" {
  command = plan

  assert {
    condition     = aws_db_instance.main.multi_az == true
    error_message = "production RDS must be Multi-AZ"
  }

  assert {
    condition     = aws_db_instance.main.backup_retention_period == 14
    error_message = "production RDS must retain backups for 14 days"
  }

  assert {
    condition     = aws_db_instance.main.deletion_protection == true
    error_message = "production RDS must have deletion protection"
  }

  assert {
    condition     = aws_db_instance.main.publicly_accessible == false
    error_message = "production RDS must never be publicly accessible"
  }
}
