output "tools_public_ip" { value = aws_eip.tools.public_ip }
output "k3s_server_private_ip" { value = aws_instance.nodes[0].private_ip }
output "k3s_worker_private_ip" { value = aws_instance.nodes[1].private_ip }
output "vpc_id" { value = aws_vpc.lab.id }
output "selected_ami" { value = aws_instance.tools.ami }
output "instance_ids" { value = concat([aws_instance.tools.id], aws_instance.nodes[*].id) }
