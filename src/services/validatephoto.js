// Vercel serverless function. It runs the same photo-validation handler as server/index.js,
// so the AI check works on the live site with no separate server.
import { handler } from "../server/index.js";

export default handler;
