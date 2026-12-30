/** Global options may precede the action. Classify the same tokens that the Host request uses. */
export function pluginCommandTokens(args: string[]) {
  const index = args.indexOf("--host");
  return args.filter((arg, i) => arg !== "--json" && (index < 0 || (i !== index && i !== index + 1)));
}

export const PLUGINS_USAGE = "plugins " + [
  "list",
  "notifications",
  "file-actions <path>",
  "install <directory-or-id>",
  "install <github-url> [--track release|branch]",
  "source-plugins <github-url>",
  "sources add <folder-or-url>",
  "sources create <folder> --name <name>",
  "sources list",
  "sources publications <source-id-or-folder>",
  "sources remove <source-id-folder-or-url>",
  "sources show <source-id-folder-or-url>",
  "about <id> [--source <source-id-folder-or-url>]",
  "install <id> --source <source-id-folder-or-url> [--sha256 <hash>] [--replace]",
  "publish <directory> --to <folder> [--platform <target>] [--min-sdk <version>] [--min-host <version>] [--source-name <name>]",
  "publish <github-url> --to <folder> [--platform <target>] [--track release|branch] [--min-sdk <version>] [--min-host <version>] [--source-name <name>]",
  "publish --installed <id> --to <source-id-or-folder> [--platform <target>] [--min-sdk <version>] [--min-host <version>] [--source-name <name>]",
  "cleanup-bundles <file...> --from <source-id-or-folder>",
  "unpublish <id> --from <source-id-or-folder>",
  "mirror (<id...>|--all) --to <source-id-or-folder>",
  "scaffold [directory] --id <id> [--template greet|screen|chart]",
  "validate <directory>",
  "dependencies <directory>",
  "bundle <directory>",
  "register <directory>",
  "register <github-url> [--track release|branch]",
  "unregister <id>",
  "trust <id> --registration <registrationId> [--digest <digest>]",
  "enable <id> [--registration <registrationId>]",
  "enable <id> --trust --registration <registrationId>",
  "disable <id>",
  "reload <id>",
  "check-screen <id> [--screen <screen>] [--file <absolute-host-path>] [--capture <path.png>]",
  "check-updates [id]",
  "update <id>",
  "secret-status <id>",
  "secret-delete <id> <name>",
  "storage-show <id>",
  "storage-clear <id> [--if-unregistered]",
  "settings <id>",
  "settings <id> --file <json-file>",
].join("|") + " --host <origin> [--json]" +
  "\nUse --replace only to switch an existing registration to a different source. For the same source, use plugins update <id>." +
  "\nUse publish --installed only for local or GitHub registrations. It uses the original folder or the recorded GitHub commit.";
