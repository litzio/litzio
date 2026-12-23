import type { SignedInUser } from "../../editor/shared/desktop-bridge.ts";
import { powershell } from "./windows-environment.ts";

/**
 * Reads only the entry of the account this process runs as, found by its token's SID.
 * Every outcome is one JSON object, so stderr never has to be read. `psbase` keeps a failed
 * connection an exception; the adapted properties would turn it into an empty value.
 */
export const DIRECTORY_SCRIPT = String.raw`
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { '{"status":"restricted"}'; exit 0 }
$ErrorActionPreference = 'Stop'
try {
  if (-not (Get-CimInstance Win32_ComputerSystem -Property PartOfDomain).PartOfDomain) { '{"status":"not-joined"}'; exit 0 }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $entry = [ADSI]('LDAP://<SID=' + $identity.User.Value + '>')
  $entry.psbase.RefreshCache([string[]]@('distinguishedName'))
  $dn = [string]$entry.psbase.Properties['distinguishedName'].Value
  if (-not $dn) { '{"status":"not-found"}'; exit 0 }
  $searcher = New-Object DirectoryServices.DirectorySearcher
  $searcher.SearchRoot = New-Object DirectoryServices.DirectoryEntry('LDAP://' + $dn.Replace('/', '\/'))
  $searcher.SearchScope = [DirectoryServices.SearchScope]::Base
  $names = [string[]]@('sn', 'givenName', 'displayName', 'department', 'title', 'mail')
  $searcher.PropertiesToLoad.AddRange($names)
  $found = $searcher.FindOne()
  if ($null -eq $found) { '{"status":"not-found"}'; exit 0 }
  $value = @{ status = 'found'; account = $identity.Name }
  foreach ($name in $names) { if ($found.Properties[$name].Count) { $value[$name] = [string]$found.Properties[$name][0] } }
  ConvertTo-Json -Compress -InputObject $value
} catch {
  ConvertTo-Json -Compress -InputObject @{ status = 'failed'; hresult = $_.Exception.GetBaseException().HResult }
}
`;

const NOT_JOINED = "not joined to a domain";

/** HRESULTs of a directory that cannot be reached, refuses the account, or has no such entry. */
const FAILURES: Record<string, string> = {
  "0x8007203a": "unreachable", "0x8007054b": "unreachable", "0x8007200e": "unreachable", "0x8007200f": "unreachable",
  "0x800706ba": "unreachable", "0x800705b4": "unreachable",
  "0x80070005": "access denied", "0x80072098": "access denied", "0x8007052e": "access denied",
  "0x80072030": "not found",
};

/** Korean names join family and given name; others put the given name first. */
function personName(family: string, given: string, display: string): string {
  if (!family || !given) return family || given || display;
  return /\p{Script=Hangul}/u.test(family + given) ? family + given : `${given} ${family}`;
}

/**
 * The letters the Editor's user button can show. A directory can hold a whole Korean name in one of the
 * two fields, and other things beside the name in displayName, so displayName counts only as Hangul alone.
 */
function nameInitials(family: string, given: string, display: string): SignedInUser["initials"] {
  const letter = (text: string) => /\p{L}/u.exec(text)?.[0].toUpperCase() ?? "";
  const hangul = (text: string) => /^\p{Script=Hangul}+/u.exec(text.normalize().replace(/\s/gu, ""))?.[0] ?? "";
  let name = "", surname = "";
  if (family && given) {
    surname = letter(family.normalize());
    name = hangul(given).slice(0, 2) || letter(given) + surname;
  } else {
    const whole = family || given ? hangul(family || given) : /^\p{Script=Hangul}+$/u.test(display.normalize()) ? display.normalize() : "";
    if (!whole) {
      name = letter(family) || letter(given);
      surname = letter(family);
    }
    else {
      name = whole.slice(-2);
      surname = whole.slice(0, 1);
    }
    // One field alone tells only its own part: a one-letter surname, or a given name too short to hold a surname.
    if (family && whole.length === 1) name = "";
    if (!family && given && whole.length < 3) surname = "";
  }
  return name || surname ? { ...(name && { name }), ...(surname && { surname }) } : undefined;
}

type Outcome = { user: SignedInUser } | { failure: string };

function readOutcome(output: string): Outcome {
  let value: Record<string, unknown>;
  // A parse error quotes the output, which can hold the user's details.
  try { value = Object(JSON.parse(output)); } catch { return { failure: "other (invalid response)" }; }
  const text = (key: string) => typeof value[key] === "string" ? value[key].trim() : "";
  if (value.status === "found" && text("account")) {
    const fields = { name: personName(text("sn"), text("givenName"), text("displayName")),
      department: text("department"), title: text("title"), email: text("mail"),
      initials: nameInitials(text("sn"), text("givenName"), text("displayName")) };
    return { user: { account: text("account"), ...Object.fromEntries(Object.entries(fields).filter(([, field]) => field)) } };
  }
  if (value.status === "not-joined") return { failure: NOT_JOINED };
  if (value.status === "not-found") return { failure: "not found" };
  if (value.status === "restricted") return { failure: "restricted" };
  if (value.status === "failed" && typeof value.hresult === "number") {
    const code = `0x${(value.hresult >>> 0).toString(16).padStart(8, "0")}`;
    return { failure: `${FAILURES[code] ?? "other"} (${code})` };
  }
  return { failure: "other (invalid response)" };
}

/**
 * The signed-in user's directory entry, or null without one. A found user and a PC outside a domain
 * are kept in memory until the app exits. Other failures are looked up again on the next call.
 */
export function signedInUser(log: (message: string) => void, run: (script: string) => Promise<string> = powershell,
  platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): () => Promise<SignedInUser | null> {
  // A local account has no directory entry, so its answer needs no process.
  const local = platform !== "win32" ||
    !!env.USERDOMAIN && env.USERDOMAIN.toLowerCase() === env.COMPUTERNAME?.toLowerCase();
  let lookup: Promise<SignedInUser | null> | undefined;
  return async () => {
    if (local) return null;
    return lookup ??= run(DIRECTORY_SCRIPT).then(readOutcome, (error: { killed?: boolean }): Outcome =>
      // The error carries the script and stderr; only its kind is logged.
      ({ failure: error.killed ? "other (timeout)" : "other (PowerShell failed)" })).then(outcome => {
      if ("user" in outcome) return outcome.user;
      log(`signed-in user lookup: ${outcome.failure}`);
      if (outcome.failure !== NOT_JOINED) lookup = undefined;
      return null;
    });
  };
}
