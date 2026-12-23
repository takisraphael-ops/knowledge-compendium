/**
 * Static word lists and token pattern for in-memory acronym harvesting.
 */
export const GENERIC = new Set([
  "ID", "IT", "OR", "AN", "BE", "DO", "IF", "NO", "OK", "SO", "TO", "US", "UK",
  "EU", "AM", "PM", "TV", "HR", "CEO", "CFO", "CTO", "THE", "AND", "FOR", "NOT",
]);

/**
 * Units and product / exam family codes. Harvested or not, these are not
 * wrapped as acronyms. Genuine initialisms such as SKU are not listed here.
 */
export const UNIT_OR_PRODUCT = new Set([
  "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB",
  "KIB", "MIB", "GIB", "TIB", "PIB",
  "BIT", "KBIT",
  "HZ", "KHZ", "MHZ", "GHZ", "THZ",
  "BPS", "KBPS", "MBPS", "GBPS", "TBPS",
  "DB", "DBM", "DBI", "DBA", "DBW", "DBUV",
  "RPM", "FPS", "DPI", "PPI", "SPI",
  "MAH", "WH", "KWH", "VA", "KVA",
  // Ampere-hour is normally written "Ah". Uppercase "AH" is Authentication
  // Header; wrapping is case-sensitive so "Ah" / "mAh" stay unwrapped.
  "NM", "MM", "CM", "KM", "KG", "MG",
  "MS", "NS", "PS",
  "SY0", "XK0", "PT0", "PK0", "CS0", "N10", "N10-009",
  "220-1201", "220-1202", "220-1101", "220-1102",
  "H100", "H200", "B200", "A100", "A10",
  "RTX", "GTX",
  "II", "III", "IV", "VI", "VII", "VIII", "IX",
  "XI", "XII", "XIII", "XIV", "XV", "XVI", "XIX", "XX", "XXI",
]);

/**
 * Conventional short expansions used when harvest yields a sentence rather
 * than the official name. Applied only to the in-memory map — never shipped
 * as a plaintext glossary file.
 */
export const OFFICIAL_EXPAND = {
  RSA: "Rivest–Shamir–Adleman",
  AH: "Authentication Header",
  TPID: "Tag Protocol Identifier",
  VID: "VLAN Identifier",
  HTTPS: "Hypertext Transfer Protocol Secure",
  CSF: "Cybersecurity Framework",
  SAML: "Security Assertion Markup Language",
  "OAuth 2.0": "Open Authorization 2.0",
  POST: "Power-On Self-Test",
  MBR: "Master Boot Record",
  SRAM: "Static RAM",
  DRAM: "Dynamic RAM",
  RAM: "Random Access Memory",
};

/** Token as it appears in a term title (paren or bare). */
export const ACR_TOKEN = String.raw`(?:Wi-Fi(?:\s*6E|\s*6|\s*7|\s*5|\s*4)?|WiFi(?:\s*6E|\s*6|\s*7|\s*5|\s*4)?|OAuth(?:\s*2\.0)?|DDoS|ATT&CK|SD-WAN|WS-Federation|LLDP-MED|VT-x|IPv[46]|802\.\d{1,2}[A-Za-z]{0,3}|CSMA\/C[AD]|TACACS\+|SHA-?\d{1,3}|MD5|3DES|NVMe|QoS|PoE|IPsec|IPSec|PCIe|PCI-E|[A-Z][A-Z0-9]{1,8}\+?|[A-Z]{2,8}\/[A-Z]{2,6}|[A-Z]{2,8}-[A-Z0-9]{1,8})`;
