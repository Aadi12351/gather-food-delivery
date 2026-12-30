terraform {
  required_version = ">= 1.6, < 2.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}
provider "aws" {
  region = var.region
  default_tags { tags = { Project = "gather-devops-lab", ManagedBy = "terraform", Owner = var.owner } }
}
data "aws_availability_zones" "available" { state = "available" }
data "aws_ssm_parameter" "al2023" { name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64" }

resource "aws_vpc" "lab" {
  cidr_block = "10.30.0.0/16"
  enable_dns_support = true
  enable_dns_hostnames = true
  tags = { Name = "gather-vpc" }
}
resource "aws_internet_gateway" "lab" { vpc_id = aws_vpc.lab.id }
resource "aws_subnet" "public" {
  vpc_id = aws_vpc.lab.id
  cidr_block = "10.30.1.0/24"
  availability_zone = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = false
  tags = { Name = "gather-public-tools-nat" }
}
resource "aws_subnet" "private" {
  count = 2
  vpc_id = aws_vpc.lab.id
  cidr_block = "10.30.${11 + count.index}.0/24"
  availability_zone = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = false
  tags = { Name = "gather-private-${count.index + 1}" }
}
resource "aws_eip" "nat" { domain = "vpc" }
resource "aws_nat_gateway" "lab" {
  allocation_id = aws_eip.nat.id
  subnet_id = aws_subnet.public.id
  depends_on = [aws_internet_gateway.lab]
}
resource "aws_route_table" "public" { vpc_id = aws_vpc.lab.id }
resource "aws_route" "public_internet" {
  route_table_id = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id = aws_internet_gateway.lab.id
}
resource "aws_route_table_association" "public" {
  subnet_id = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}
resource "aws_route_table" "private" { vpc_id = aws_vpc.lab.id }
resource "aws_route" "private_egress" {
  route_table_id = aws_route_table.private.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id = aws_nat_gateway.lab.id
}
resource "aws_route_table_association" "private" {
  count = 2
  subnet_id = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}

resource "aws_security_group" "tools" {
  name_prefix = "gather-tools-"
  vpc_id = aws_vpc.lab.id
  description = "SSH from owner; HTTPS application and CI webhook entry point"
}
resource "aws_security_group" "nodes" {
  name_prefix = "gather-nodes-"
  vpc_id = aws_vpc.lab.id
  description = "Private K3s nodes, accessible through tools host"
}
resource "aws_vpc_security_group_egress_rule" "tools" {
  security_group_id = aws_security_group.tools.id
  cidr_ipv4 = "0.0.0.0/0"
  ip_protocol = "-1"
}
resource "aws_vpc_security_group_egress_rule" "nodes" {
  security_group_id = aws_security_group.nodes.id
  cidr_ipv4 = "0.0.0.0/0"
  ip_protocol = "-1"
}
resource "aws_vpc_security_group_ingress_rule" "tools_ssh" {
  security_group_id = aws_security_group.tools.id
  cidr_ipv4 = var.admin_cidr
  ip_protocol = "tcp"
  from_port = 22
  to_port = 22
}
resource "aws_vpc_security_group_ingress_rule" "web" {
  for_each = toset(["80", "443"])
  security_group_id = aws_security_group.tools.id
  cidr_ipv4 = "0.0.0.0/0"
  ip_protocol = "tcp"
  from_port = tonumber(each.value)
  to_port = tonumber(each.value)
}
resource "aws_vpc_security_group_ingress_rule" "tools_to_nodes" {
  for_each = toset(["22", "6443", "30080"])
  security_group_id = aws_security_group.nodes.id
  referenced_security_group_id = aws_security_group.tools.id
  ip_protocol = "tcp"
  from_port = tonumber(each.value)
  to_port = tonumber(each.value)
}
resource "aws_vpc_security_group_ingress_rule" "nodes_internal_tcp" {
  for_each = toset(["6443", "10250", "9100"])
  security_group_id = aws_security_group.nodes.id
  referenced_security_group_id = aws_security_group.nodes.id
  ip_protocol = "tcp"
  from_port = tonumber(each.value)
  to_port = tonumber(each.value)
}
resource "aws_vpc_security_group_ingress_rule" "vxlan" {
  security_group_id = aws_security_group.nodes.id
  referenced_security_group_id = aws_security_group.nodes.id
  ip_protocol = "udp"
  from_port = 8472
  to_port = 8472
}
resource "aws_vpc_security_group_ingress_rule" "tools_metrics" {
  security_group_id = aws_security_group.tools.id
  referenced_security_group_id = aws_security_group.nodes.id
  ip_protocol = "tcp"
  from_port = 9100
  to_port = 9100
}

resource "aws_iam_role" "ssm" {
  name_prefix = "gather-ec2-"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "ssm" {
  role = aws_iam_role.ssm.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}
resource "aws_iam_instance_profile" "lab" { role = aws_iam_role.ssm.name }
resource "aws_instance" "tools" {
  ami = var.ami_id != "" ? var.ami_id : data.aws_ssm_parameter.al2023.value
  instance_type = var.tools_instance_type
  subnet_id = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.tools.id]
  key_name = var.key_name
  iam_instance_profile = aws_iam_instance_profile.lab.name
  metadata_options { http_tokens = "required" }
  root_block_device { volume_size = 60
    volume_type = "gp3"
    encrypted = true
  }
  tags = { Name = "gather-tools" }
}
resource "aws_eip" "tools" {
  domain = "vpc"
  instance = aws_instance.tools.id
  depends_on = [aws_internet_gateway.lab]
}
resource "aws_instance" "nodes" {
  count = 2
  ami = var.ami_id != "" ? var.ami_id : data.aws_ssm_parameter.al2023.value
  instance_type = var.node_instance_type
  subnet_id = aws_subnet.private[count.index].id
  vpc_security_group_ids = [aws_security_group.nodes.id]
  key_name = var.key_name
  iam_instance_profile = aws_iam_instance_profile.lab.name
  metadata_options { http_tokens = "required" }
  root_block_device { volume_size = 60
    volume_type = "gp3"
    encrypted = true
  }
  tags = { Name = count.index == 0 ? "gather-k3s-server" : "gather-k3s-worker" }
  depends_on = [aws_route.private_egress]
}
