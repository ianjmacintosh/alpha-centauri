#!/usr/bin/env node
/**
 * Generate `src/routeTree.gen.ts` without running a full Vite build so
 * `npm run typecheck` works on a fresh checkout where the gitignored route
 * tree does not exist yet.
 */
import { Generator, getConfig } from "@tanstack/router-generator";

const root = process.cwd();
const config = getConfig({ target: "react", autoCodeSplitting: true }, root);
const generator = new Generator({ config, root });
await generator.run();
