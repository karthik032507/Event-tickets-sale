import * as usersService from "../services/users.service.js";

export async function updateRole(req, res) {
  const user = await usersService.setRole(req.user.id, req.params.id, req.body.role);
  res.json({ user });
}
