variable "region" { type = string
  default = "ap-south-1"
}
variable "owner" { type = string }
variable "key_name" { type = string }
variable "admin_cidr" {
  type = string
  description = "Your current public IPv4 address as a /32; never 0.0.0.0/0"
  validation {
    condition = can(cidrhost(var.admin_cidr, 0)) && endswith(var.admin_cidr, "/32")
    error_message = "Use your public IPv4 address followed by /32."
  }
}
variable "tools_instance_type" { type = string
  default = "t3.xlarge"
}
variable "node_instance_type" { type = string
  default = "t3.large"
}
variable "ami_id" { type = string
  default = ""
  description = "Set the reviewed AMI ID after initial selection to avoid an implicit AMI change on a later plan."
}
