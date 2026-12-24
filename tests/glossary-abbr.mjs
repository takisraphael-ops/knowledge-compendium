import { check } from "./harness.mjs";
import { buildAbbrIndex, clearAbbrIndex, listAbbrHits, listAbbrKeys } from "../js/abbr.js";
import { buildGlossary, listGlossaryEntries } from "../js/glossary.js";

export async function runGlossaryAbbr() {
  const netRoot = { id: "net-root", title: "Networking", parentId: "", tags: [] };
  const netGloss = {
    id: "ncloud-gloss",
    title: "Glossary: Cloud, virtualization & SDN",
    parentId: "net-root",
    tags: ["glossary"],
    expanded:
      "**Specimen address.** The painted label on a specimen drawer in a practice lab, which names the drawer itself and is not normally handed to a workstation on that bench.\n" +
      "**Private network segment / virtual network.** A fenced-off practice paddock inside a shared public meadow.\n" +
      "**IP address.** An identifier assigned to a host on an IP network.\n" +
      "**OS.** Operating system, the software that manages hardware and processes.\n" +
      "**DNS.** Domain Name System, which resolves names to addresses.\n" +
      "**IPS.** Intrusion Prevention System, which can block detected attacks.\n" +
      "**IP.** Internet Protocol, the routed packet protocol.\n" +
      "**Subnet filter vs instance filter.** On a practice bench, a **security group** is a sticky, desk-level permit card; a **network ACL** is a one-shot, aisle-level numbered card and must list both inbound and outbound rows.\n",
  };
  const netIndex = {
    byId: new Map([
      ["net-root", netRoot],
      ["ncloud-gloss", netGloss],
    ]),
  };
  const netSubjects = [{ slug: "networking", rootId: "net-root", title: "Networking" }];
  buildAbbrIndex(netIndex, { subjects: netSubjects });
  const abbrKeys = listAbbrKeys();
  check(
    "Specimen address is not harvested as a SPECIMEN acronym",
    !abbrKeys.includes("SPECIMEN") && !abbrKeys.includes("NETWORK") && abbrKeys.includes("IP") && abbrKeys.includes("IPS") && abbrKeys.includes("DNS") && abbrKeys.includes("OS")
  );
  buildGlossary(netIndex, { subjects: netSubjects });
  const netEntry = listGlossaryEntries().find((e) => /specimen address/i.test(e.title));
  const networkHeading = listGlossaryEntries().find((e) => e.title === "SPECIMEN" || e.slug === "specimen");
  check(
    "glossary heading for Specimen address keeps the full term",
    netEntry && netEntry.title === "Specimen address" && !networkHeading &&
    (netEntry.senses || []).some((s) => /handed to a workstation/i.test(s.def || ""))
  );

  const vpcHits = (text) => listAbbrHits(text, "networking");
  check(
    "abbr matcher wraps DNS plurals and possessives, not DN or IPS as a shorter key",
    vpcHits("Two practice DNSs, a specimen group").some((h) => h.surface === "DNSs" && h.key === "DNS") &&
    vpcHits("the DNS's routing table").some((h) => h.surface === "DNS's" && h.key === "DNS") &&
    vpcHits("the DNS’s routing table").some((h) => h.surface === "DNS’s" && h.key === "DNS") &&
    vpcHits("DNS records").some((h) => h.surface === "DNS" && h.key === "DNS") &&
    !vpcHits("DNS records").some((h) => h.key === "DN") &&
    vpcHits("an IPS blocks traffic").some((h) => h.surface === "IPS" && h.key === "IPS") &&
    vpcHits("two IPs on a host").some((h) => h.surface === "IPs" && h.key === "IP")
  );

  clearAbbrIndex();
  check(
    "clearAbbrIndex clears in-memory abbreviation lookup table",
    listAbbrKeys().length === 0 && listAbbrHits("DNS and IPS", "networking").length === 0
  );

}
