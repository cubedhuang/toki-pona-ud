import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import {
	defaultClientConditions,
	defaultServerConditions,
	defineConfig,
} from "vite";

export default defineConfig({
	plugins: [
		sveltekit({ adapter: adapter(), preprocess: vitePreprocess() }),
		tailwindcss(),
	],
	// Import the parser's TypeScript source so edits reload without a build.
	resolve: {
		conditions: ["source", ...defaultClientConditions],
	},
	ssr: {
		noExternal: ["ilo-nasin"],
		resolve: {
			conditions: ["source", ...defaultServerConditions],
			externalConditions: ["source"],
		},
	},
});
