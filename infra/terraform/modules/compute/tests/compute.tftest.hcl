// R02-M: static compute posture. Plan-only, mock provider, no credentials.
mock_provider "aws" {}

variables {
  project                 = "hs"
  environment             = "staging"
  region                  = "us-east-1"
  vpc_id                  = "vpc-00000000000000000"
  app_subnet_ids          = ["subnet-00000000000000001", "subnet-00000000000000002"]
  api_security_group_id   = "sg-00000000000000001"
  admin_security_group_id = "sg-00000000000000002"
  api_target_group_arn    = "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/hs-staging-api/0000000000000000"
  admin_target_group_arn  = "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/hs-staging-admin/0000000000000000"
  api_image               = "000000000000.dkr.ecr.us-east-1.amazonaws.com/hs-staging-api@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  admin_image             = "000000000000.dkr.ecr.us-east-1.amazonaws.com/hs-staging-admin@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  worker_image            = "000000000000.dkr.ecr.us-east-1.amazonaws.com/hs-staging-worker@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  api_desired_count       = 1
  admin_desired_count     = 1
  kms_key_arn             = "arn:aws:kms:us-east-1:000000000000:key/00000000-0000-0000-0000-000000000000"
}

run "no_public_compute" {
  command = plan

  assert {
    condition     = aws_ecs_service.api.network_configuration[0].assign_public_ip == false
    error_message = "API tasks must not receive public IPs"
  }

  assert {
    condition     = aws_ecs_service.admin.network_configuration[0].assign_public_ip == false
    error_message = "admin tasks must not receive public IPs"
  }

  assert {
    condition     = aws_ecs_service.worker.network_configuration[0].assign_public_ip == false
    error_message = "worker tasks must not receive public IPs and must have no inbound rule"
  }
}

run "fargate_and_immutable_images" {
  command = plan

  assert {
    condition     = aws_ecs_task_definition.api.requires_compatibilities == toset(["FARGATE"])
    error_message = "API must run on FARGATE"
  }

  assert {
    condition     = can(regex("@sha256:", aws_ecs_task_definition.api.container_definitions))
    error_message = "API image must be pinned by digest, never a mutable tag"
  }

  assert {
    condition     = can(regex("@sha256:", aws_ecs_task_definition.worker.container_definitions))
    error_message = "worker image must be pinned by digest, never a mutable tag"
  }
}

run "required_tags_present" {
  command = plan

  assert {
    condition     = aws_ecs_cluster.main.tags["Project"] == "hs" && aws_ecs_cluster.main.tags["Environment"] == "staging"
    error_message = "ECS cluster must carry the required Project/Environment tags"
  }

  assert {
    condition     = aws_cloudwatch_log_group.api.tags["Environment"] == "staging"
    error_message = "log groups must carry the Environment tag"
  }
}
