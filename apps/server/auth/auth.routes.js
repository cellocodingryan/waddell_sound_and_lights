import { Router } from "express";
import { authLimiter } from "../security/rateLimit.js";
import { register, login, logout, me } from "./auth.controller.js";

export const authRouter = Router();

authRouter.use(authLimiter);
authRouter.post("/register", register);
authRouter.post("/login", login);
authRouter.post("/logout", logout);
authRouter.get("/me", me);
