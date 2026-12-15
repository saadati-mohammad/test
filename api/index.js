// Vercel Function entry: re-exports the compiled Express app from server/dist.
// (The server workspace is built by the root buildCommand; see vercel.json.)
export { default } from "../server/dist/server/src/vercel.js";
