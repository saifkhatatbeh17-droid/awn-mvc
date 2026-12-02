// Tailwind for the five role dashboards (parent, principal, student, supervisor, teacher), built locally
// instead of the Play CDN. The theme stays in awn-mvc/wwwroot/js/config/tailwind.js, which the CDN used to read
// in the browser; it is evaluated here so there is one source. Rebuild with: npm run build:tailwind
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { tailwind: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "awn-mvc/wwwroot/js/config/tailwind.js"), "utf8"), sandbox);

module.exports = {
  ...sandbox.tailwind.config,
  // Classes are written in the views and in the scripts that render the dashboards.
  content: [
    "./awn-mvc/Views/**/*.cshtml",
    "./awn-mvc/wwwroot/js/**/*.js",
    "!./awn-mvc/wwwroot/js/vendor/**",
  ],
  plugins: [require("@tailwindcss/forms"), require("@tailwindcss/container-queries")],
};
