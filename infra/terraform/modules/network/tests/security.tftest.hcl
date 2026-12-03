// R02-M: static network security posture. Plan-only, mock provider, no credentials.
mock_provider "aws" {}

variables {
  project             = "hs"
  environment         = "staging"
  region              = "us-east-1"
  vpc_cidr            = "10.20.0.0/20"
  public_subnet_cidrs = ["10.20.0.0/24", "10.20.1.0/24"]
  app_subnet_cidrs    = ["10.20.4.0/24", "10.20.5.0/24"]
  data_subnet_cidrs   = ["10.20.8.0/24", "10.20.9.0/24"]
  availability_zones  = ["us-east-1a", "us-east-1b"]
  nat_count           = 1
}

run "private_tiers_use_the_private_cidrs" {
  command = plan
  // The map_public_ip_on_launch=false literal is enforced by the static
  // source checker (mocks report that Optional+Computed attribute as
  // unknown); here we prove the private tiers are wired to the private
  // CIDR inputs and sized to two AZs.

  assert {
    condition     = [for s in aws_subnet.app : s.cidr_block] == ["10.20.4.0/24", "10.20.5.0/24"]
    error_message = "app subnets must use the private app-tier CIDRs"
  }

  assert {
    condition     = [for s in aws_subnet.data : s.cidr_block] == ["10.20.8.0/24", "10.20.9.0/24"]
    error_message = "data subnets must use the private data-tier CIDRs"
  }
}

run "compute_and_data_ingress_is_sg_referenced_not_open" {
  command = plan

  assert {
    condition     = aws_vpc_security_group_ingress_rule.api_from_alb.cidr_ipv4 == null && aws_vpc_security_group_ingress_rule.api_from_alb.from_port == 8080
    error_message = "API ingress must be SG-referenced from the ALB on 8080, never a CIDR"
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.admin_from_alb.cidr_ipv4 == null && aws_vpc_security_group_ingress_rule.admin_from_alb.from_port == 3000
    error_message = "admin ingress must be SG-referenced from the ALB on 3000, never a CIDR"
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.rds_from_api.cidr_ipv4 == null && aws_vpc_security_group_ingress_rule.rds_from_api.from_port == 5432
    error_message = "RDS ingress must be SG-referenced on 5432, never a CIDR"
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.rds_from_admin.cidr_ipv4 == null
    error_message = "RDS admin ingress must be SG-referenced, never a CIDR"
  }
}

run "alb_is_only_internet_facing_surface" {
  command = plan

  assert {
    condition     = aws_vpc_security_group_ingress_rule.alb_https.cidr_ipv4 == "0.0.0.0/0" && aws_vpc_security_group_ingress_rule.alb_https.from_port == 443
    error_message = "ALB HTTPS ingress must be exactly 443 from the internet"
  }

  assert {
    condition     = aws_vpc_security_group_ingress_rule.alb_http.cidr_ipv4 == "0.0.0.0/0" && aws_vpc_security_group_ingress_rule.alb_http.from_port == 80
    error_message = "ALB HTTP ingress must be exactly 80 from the internet (redirect to TLS)"
  }
}

run "s3_gateway_endpoint_and_required_tags" {
  command = plan

  assert {
    condition     = aws_vpc_endpoint.s3.vpc_endpoint_type == "Gateway"
    error_message = "an S3 gateway endpoint is required (no unrestricted egress via NAT for S3)"
  }

  assert {
    condition     = aws_vpc.main.tags["Project"] == "hs" && aws_vpc.main.tags["Environment"] == "staging"
    error_message = "VPC must carry the required Project/Environment tags"
  }
}

run "names_are_environment_separated" {
  command = plan

  assert {
    condition     = can(regex("staging", aws_vpc.main.tags["Name"]))
    error_message = "VPC name must embed the environment (separation guard)"
  }
}
