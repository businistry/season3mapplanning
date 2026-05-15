const esbuild = require("esbuild");

esbuild.build({
  entryPoints: ["src/discord-activity.js"],
  bundle: true,
  format: "esm",
  minify: true,
  sourcemap: false,
  outfile: "discord-activity.bundle.js"
}).catch(error => {
  console.error(error);
  process.exit(1);
});
