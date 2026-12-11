import { Router } from "express";
import shareCodes from "./shareCodes.js";

const router = Router();

router.use("/share-codes", shareCodes);

export default router;
