// oxlint-disable effecttsgo/node-builtin-import -- a script run by hand, with plain synchronous file reads.
/**
 * Writes src/icons/appIcons.generated.ts: the Phosphor Bold drawings that replace the app's
 * Lucide icons. Run it with the `assets` folder of the @phosphor-icons/core package:
 *
 *   node scripts/generate-phosphor-icons.ts <package>/assets
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// oxlint-disable-next-line eslint/no-restricted-imports -- reads the name of every icon
import * as Lucide from "lucide-react";

const assets = process.argv[2];
if (!assets) throw new Error("Give the assets folder of @phosphor-icons/core.");

// Lucide name to Phosphor name. An icon that is missing here keeps its Lucide drawing, which has
// almost the same line width. That is on purpose where Phosphor has one drawing for several
// meanings: closed, draft and open pull requests, worktree and code folders, a switched-off alarm.
const NAMES: Record<string, string> = {
  Activity: "pulse",
  AlarmClock: "alarm",
  AlertTriangle: "warning",
  AppWindow: "app-window",
  Archive: "archive",
  ArchiveX: "box-arrow-up",
  ArrowDown: "arrow-down",
  ArrowDownUp: "arrows-down-up",
  ArrowLeft: "arrow-left",
  ArrowRight: "arrow-right",
  ArrowRightLeft: "arrows-left-right",
  ArrowUp: "arrow-up",
  ArrowUpCircle: "arrow-circle-up",
  ArrowUpDown: "arrows-down-up",
  ArrowUpLeft: "arrow-up-left",
  ArrowUpRight: "arrow-up-right",
  AtSign: "at",
  AudioLines: "waveform",
  Battery: "battery-full",
  Blocks: "shapes",
  BookMarked: "book-bookmark",
  BookOpen: "book-open",
  Bookmark: "bookmark",
  Bot: "robot",
  Box: "cube",
  Brain: "brain",
  Bug: "bug",
  Building: "building",
  Cable: "plugs-connected",
  Calendar: "calendar-blank",
  CalendarClock: "calendar-dots",
  Camera: "camera",
  ChartNoAxesColumn: "chart-bar",
  Check: "check",
  CheckCheck: "checks",
  CheckCircle2: "check-circle",
  ChevronDown: "caret-down",
  ChevronLeft: "caret-left",
  ChevronRight: "caret-right",
  ChevronUp: "caret-up",
  ChevronsDownUp: "arrows-in-line-vertical",
  ChevronsLeftRightEllipsis: "arrows-horizontal",
  ChevronsUpDown: "caret-up-down",
  Circle: "circle",
  CircleAlert: "warning-circle",
  CircleArrowUp: "arrow-circle-up",
  CircleCheck: "check-circle",
  CircleDashed: "circle-dashed",
  CircleDot: "radio-button",
  CircleHelp: "question",
  CircleSlash: "prohibit",
  CircleStop: "stop-circle",
  CircleX: "x-circle",
  ClipboardCopy: "clipboard-text",
  Clock: "clock",
  Clock3: "clock",
  ClockAlert: "clock-countdown",
  Cloud: "cloud",
  CloudDownload: "cloud-arrow-down",
  CloudOff: "cloud-slash",
  CloudUpload: "cloud-arrow-up",
  Code: "code-simple",
  Code2: "code",
  CodeXml: "code",
  Columns2: "square-split-horizontal",
  Copy: "copy",
  CornerLeftUp: "arrow-bend-left-up",
  CornerUpRight: "arrow-bend-up-right",
  Cpu: "cpu",
  Database: "database",
  Download: "download-simple",
  Ellipsis: "dots-three",
  Eraser: "eraser",
  ExternalLink: "arrow-square-out",
  Eye: "eye",
  EyeOff: "eye-slash",
  File: "file",
  FileCode2: "file-code",
  FileJson: "brackets-curly",
  FileSearch: "file-magnifying-glass",
  FileSpreadsheet: "file-xls",
  FileText: "file-text",
  Files: "files",
  Film: "film-strip",
  FingerprintPattern: "fingerprint",
  FlaskConical: "flask",
  FoldVertical: "arrows-in-line-vertical",
  Folder: "folder",
  FolderClosed: "folder",
  FolderOpen: "folder-open",
  FolderPlus: "folder-plus",
  FolderTree: "tree-structure",
  FolderX: "folder-minus",
  Gauge: "gauge",
  Gift: "gift",
  GitBranch: "git-branch",
  GitCommit: "git-commit",
  GitCommitHorizontal: "git-commit",
  GitFork: "git-fork",
  GitMerge: "git-merge",
  Globe: "globe",
  Globe2: "globe-hemisphere-west",
  Grid2x2: "grid-four",
  Grid3x3: "grid-nine",
  GripVertical: "dots-six-vertical",
  Hammer: "hammer",
  HardDrive: "hard-drive",
  Hash: "hash",
  Headphones: "headphones",
  History: "clock-counter-clockwise",
  Home: "house",
  Hourglass: "hourglass",
  House: "house",
  Image: "image",
  Inbox: "tray",
  Info: "info",
  KeyRound: "key",
  Keyboard: "keyboard",
  Languages: "translate",
  Laptop: "laptop",
  Layers: "stack",
  LayoutGrid: "squares-four",
  Lightbulb: "lightbulb",
  Link: "link",
  Link2: "link-simple",
  Link2Off: "link-simple-break",
  ListChecks: "list-checks",
  ListFilter: "funnel-simple",
  ListPlus: "list-plus",
  ListTodo: "list-checks",
  ListTree: "tree-view",
  LoaderCircle: "circle-notch",
  Lock: "lock",
  LockOpen: "lock-open",
  LogIn: "sign-in",
  Mail: "envelope",
  MailOpen: "envelope-open",
  Maximize: "corners-out",
  Maximize2: "arrows-out-simple",
  MemoryStick: "memory",
  MessageCircle: "chat-circle",
  MessageSquare: "chat",
  MessageSquareOff: "chat-slash",
  MessageSquareText: "chat-text",
  MessagesSquare: "chats",
  Mic: "microphone",
  MicOff: "microphone-slash",
  Minimize2: "arrows-in-simple",
  Minus: "minus",
  Monitor: "monitor",
  MonitorSmartphone: "devices",
  MonitorUp: "monitor-arrow-up",
  Moon: "moon",
  MoreHorizontal: "dots-three",
  MoreVertical: "dots-three-vertical",
  MousePointer2: "cursor",
  MousePointerClick: "cursor-click",
  MoveUpRight: "arrow-up-right",
  Network: "network",
  OctagonAlert: "warning-octagon",
  Package: "package",
  Paintbrush: "paint-brush",
  Palette: "palette",
  PanelLeft: "sidebar-simple",
  PanelLeftClose: "sidebar",
  PanelRight: "sidebar-simple",
  PanelsTopLeft: "layout",
  Paperclip: "paperclip",
  Pause: "pause",
  PenLine: "pencil-simple-line",
  Pencil: "pencil-simple",
  PictureInPicture2: "picture-in-picture",
  Pilcrow: "paragraph",
  Pin: "push-pin",
  PinOff: "push-pin-slash",
  Play: "play",
  Plug: "plug",
  Plug2: "plug",
  Plus: "plus",
  Power: "power",
  Presentation: "presentation",
  QrCode: "qr-code",
  Quote: "quotes",
  RadioTower: "broadcast",
  Redo2: "arrow-u-up-right",
  RefreshCw: "arrows-clockwise",
  Reply: "arrow-bend-up-left",
  RotateCcw: "arrow-counter-clockwise",
  RotateCw: "arrow-clockwise",
  Route: "path",
  Rows2: "square-split-vertical",
  Scale: "scales",
  Scan: "scan",
  ScrollText: "scroll",
  Search: "magnifying-glass",
  Send: "paper-plane-tilt",
  Server: "hard-drives",
  Settings: "gear",
  Settings2: "sliders",
  Share: "export",
  Shield: "shield",
  ShieldCheck: "shield-check",
  ShieldOff: "shield-slash",
  ShieldQuestion: "shield-warning",
  Shuffle: "shuffle",
  SlidersHorizontal: "sliders-horizontal",
  Smartphone: "device-mobile",
  SmilePlus: "smiley",
  Square: "square",
  SquareArrowDownLeft: "arrow-square-down-left",
  SquareArrowOutUpRight: "arrow-square-out",
  SquareDashed: "selection",
  SquareMenu: "list",
  SquarePen: "note-pencil",
  SquareSplitHorizontal: "square-split-horizontal",
  SquareSplitVertical: "square-split-vertical",
  Star: "star",
  Sun: "sun",
  Table2: "table",
  Tablet: "device-tablet",
  Tag: "tag",
  Target: "target",
  Terminal: "terminal",
  TerminalSquare: "terminal-window",
  Text: "text-align-left",
  TextSearch: "list-magnifying-glass",
  Ticket: "ticket",
  Timer: "timer",
  Trash2: "trash",
  TrendingDown: "trend-down",
  TrendingUp: "trend-up",
  TriangleAlert: "warning",
  Type: "text-t",
  Undo2: "arrow-u-up-left",
  UnfoldVertical: "arrows-out-line-vertical",
  Unlink2: "link-simple-break",
  Unplug: "plugs",
  Upload: "upload-simple",
  User: "user",
  UserCheck: "user-check",
  UserPlus: "user-plus",
  UserRound: "user",
  UserRoundX: "user-minus",
  Users: "users",
  Volume2: "speaker-high",
  VolumeOff: "speaker-slash",
  VolumeX: "speaker-x",
  WifiOff: "wifi-slash",
  Workflow: "flow-arrow",
  Wrench: "wrench",
  X: "x",
  XCircle: "x-circle",
  Zap: "lightning",
};
// The thread menu draws its icons by name, outside React.
const IN_MENUS = [
  "Archive",
  "Check",
  "ChevronRight",
  "CircleCheck",
  "Clock",
  "Code",
  "Columns2",
  "Copy",
  "Ellipsis",
  "Folder",
  "FolderPlus",
  "FolderTree",
  "GitBranch",
  "Hash",
  "Link",
  "ListTree",
  "MailOpen",
  "MessageSquare",
  "MonitorUp",
  "Pencil",
  "Pin",
  "PinOff",
  "RefreshCw",
  "Settings",
  "Square",
  "SquareArrowDownLeft",
  "SquareArrowOutUpRight",
  "TextSearch",
  "Timer",
  "Trash2",
  "UserPlus",
];
// Phosphor draws on a grid of 256, Lucide on 24, so an icon is scaled by 24 / 256.
const TURNED: Record<string, string> = {
  PanelRight: `translate(24) scale(-.09375 .09375)`,
};
// `fill-current` fills these in the app, as for a favorite or a stop button.
const FILLABLE = new Set(["Pause", "Pin", "Play", "Square", "Star", "Zap"]);

function pathsOf(name: string, weight: "bold" | "fill"): string[] {
  const svg = NodeFS.readFileSync(NodePath.join(assets!, weight, `${name}-${weight}.svg`), "utf8");
  const paths = [...svg.matchAll(/<(\w+) ([^>]*)\/>/g)];
  return paths.map(([, tag, attributes]) => {
    const d = tag === "path" ? /^d="([^"]+)"$/.exec(attributes!)?.[1] : undefined;
    if (d === undefined) throw new Error(`${name}-${weight} is not only plain paths.`);
    return d;
  });
}

// The class stays Lucide's (`lucide-circle-dot`), so styles and tests still find the icon.
function classNameOf(lucide: string): string {
  const original = (Lucide as Record<string, unknown>)[lucide] as { displayName?: string };
  if (!original?.displayName) throw new Error(`Lucide has no ${lucide}.`);
  return original.displayName.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

const icons = Object.entries(NAMES)
  .toSorted(([a], [b]) => (a < b ? -1 : 1))
  .map(([lucide, phosphor]) => {
    const turn = TURNED[lucide];
    const args = [
      JSON.stringify(classNameOf(lucide)),
      JSON.stringify(pathsOf(phosphor, "bold").join("")),
      ...(FILLABLE.has(lucide)
        ? [JSON.stringify(pathsOf(phosphor, "fill").join(""))]
        : turn
          ? ["undefined"]
          : []),
      ...(turn ? [JSON.stringify(turn)] : []),
    ];
    return `export const ${lucide}Icon = /* @__PURE__ */ icon(${args.join(", ")});\nexport { ${lucide}Icon as ${lucide} };`;
  });

NodeFS.writeFileSync(
  NodePath.join(import.meta.dirname, "../src/icons/appIcons.generated.ts"),
  `// Generated by scripts/generate-phosphor-icons.ts from Phosphor Icons 2.1.1 (MIT, see
// LICENSE.phosphor). Change the names there, not here.
// The app's own code gets this file for \`lucide-react\`; see vite/appIcons.ts.
import { icon } from "./phosphorIcon";

// An icon without a drawing below, such as one T3 Code adds later, stays Lucide's.
// oxlint-disable-next-line eslint/no-restricted-imports -- passes every icon on
export * from "lucide-react";

${icons.join("\n")}
`,
);
const menuIcons = IN_MENUS.map((lucide) => {
  const name = lucide.replace(/^Trash2$/, "Trash").replace(/([a-z])([A-Z0-9])/g, "$1-$2");
  return `  ${JSON.stringify(name.toLowerCase())}: ${JSON.stringify(pathsOf(NAMES[lucide]!, "bold").join(""))},`;
});
NodeFS.writeFileSync(
  NodePath.join(import.meta.dirname, "../src/icons/menuIcons.generated.ts"),
  `// Generated by scripts/generate-phosphor-icons.ts from Phosphor Icons 2.1.1 (MIT, see
// LICENSE.phosphor). Change the names there, not here.
export const MENU_ICONS: Readonly<Record<string, string>> = {
${menuIcons.join("\n")}
};
`,
);
console.log(`${icons.length} icons`);
