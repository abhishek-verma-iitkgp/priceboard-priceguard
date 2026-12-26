"""Build Priceboard + PriceGuard from the original single-file Priceboard.

Patches are anchored on exact strings and fail loudly if the original
changes, so this never silently produces a half-integrated file.
"""
import pathlib

root = pathlib.Path(__file__).parent
html = (root / "Priceboard-original.html").read_text()
js = (root / "guardrails.js").read_text()
css = (root / "guardrails.css").read_text()


def patch(old: str, new: str, label: str) -> None:
    global html
    assert html.count(old) == 1, f"{label}: anchor found {html.count(old)} times"
    html = html.replace(old, new)
    print(f"patched: {label}")


patch("['review', 'Review queue', 'review'], ['sources'",
      "['review', 'Review queue', 'review'], ['guardrails', 'Guardrails', 'report'], ['sources'",
      "nav item")
patch("review: 'Review queue',\n  sources: 'Data sources'",
      "review: 'Review queue',\n  guardrails: 'Guardrails · PriceGuard',\n  sources: 'Data sources'",
      "title")
patch("${navItems.slice(0, 4).map(item).join('')}",
      "${navItems.slice(0, 5).map(item).join('')}", "sidebar workspace items")
patch("${item(navItems[4])}", "${item(navItems[5])}", "sidebar data item")
patch("const count = id === 'watch' ? visible.filter(x => x.signal).length : id === 'review' ? S.review.length : null;",
      "const count = id === 'watch' ? visible.filter(x => x.signal).length : id === 'review' ? S.review.length : id === 'guardrails' ? pgDecisions().decisions.filter(d => d.action === 'MATCH_PRICE').length : null;",
      "sidebar badge")
patch("tab === 'matrix' ? matrixTop() : sources()",
      "tab === 'matrix' ? matrixTop() : tab === 'guardrails' ? guardrailsTop() : sources()",
      "render view")
patch("review: 'Verify flagged observations before using them in comparisons.',",
      "review: 'Verify flagged observations before using them in comparisons.',\n    guardrails: 'What automation may propose, what guardrails block, and what needs a human.',",
      "view note")
patch("${tab === 'sources' ? '' : workspaceTable()}",
      "${tab === 'sources' || tab === 'guardrails' ? '' : workspaceTable()}", "skip workspace table")
patch("if (tab !== 'sources') renderTable();",
      "if (tab !== 'sources' && tab !== 'guardrails') renderTable();", "skip table render")
patch("case 'matrix':\n        navigate('matrix');\n        break;",
      "case 'matrix':\n        navigate('matrix');\n        break;\n      case 'guardrails':\n        navigate('guardrails');\n        break;\n      case 'pg-rules':\n        pgApplyRules();\n        break;\n      case 'pg-approve':\n        pgApprove(i);\n        break;\n      case 'pg-export':\n        pgExport();\n        break;",
      "actions")
patch("<h3>Watchlist and reports</h3>",
      "<h3>Guardrails (PriceGuard)</h3>\n    <p>Guardrails turn price gaps into decisions: MATCH PRICE only when the offer is comparable and within your discount cap, margin floor and daily budget; BLOCKED when a guardrail stops automation; REVIEW when the match itself is questionable. Approvals are recorded in an audit log. Tune the rules at the top of the Guardrails view.</p>\n    <h3>Watchlist and reports</h3>",
      "user guide")

patch("${btn('engine', '<span>Match price list</span><small class=\"beta\">Beta</small>', 'layers')}",
      "${btn('engine', '<span>Match price list</span><small class=\"beta\">Beta</small>', 'layers')}\n      ${btn('pg-load-real', '<span>Load real INR prices</span><small class=\"beta\">Real data</small>', 'down')}",
      "sidebar real-data button")
patch("case 'pg-export':\n        pgExport();\n        break;",
      "case 'pg-export':\n        pgExport();\n        break;\n      case 'pg-load-real':\n        pgLoadReal();\n        break;",
      "real-data action")
patch("else if (age > 24) problems.push('Older than 24h');",
      "else if (age > (r.source === 'open-prices' ? 24 * 365 : 24)) problems.push(r.source === 'open-prices' ? 'Older than 1 year' : 'Older than 24h');",
      "age-aware stale check for real feed")

patch("req.onerror = req.onblocked = () => reject(Error('Storage unavailable'));",
      "req.onerror = req.onblocked = () => reject(Error('Storage unavailable')); setTimeout(() => reject(Error('Storage timed out')), 2500);",
      "storage open timeout fallback")

patch("const v = await readState();",
      "const v = await Promise.race([readState(), new Promise(r => setTimeout(() => { backend = 'session'; r(null); }, 3000))]);",
      "state load hard timeout")
patch("</style>", css + "</style>", "css")
patch("function render() {", js + "\nfunction render() {", "guardrails engine")
patch("<title>Priceboard · Competitor pricing intelligence</title>",
      "<title>Priceboard + PriceGuard · Pricing intelligence with guardrails</title>", "page title")

out = root / "Priceboard-PriceGuard.html"
out.write_text(html)
print(f"wrote {out} ({len(html)/1e6:.2f} MB)")
