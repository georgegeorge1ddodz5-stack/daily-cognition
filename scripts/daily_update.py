#!/usr/bin/env python3
"""
Daily Cognition Local & CI Updater (Zero third-party dependencies - Python 3 stdlib only)
- Reads DEEPSEEK_API_KEY from environment or local .env file
- Fetches strictly authoritative, free-to-read primary sources (RSS/Atom + GitHub API)
- Reads data/preferences.json to personalize topic selection
- Calls DeepSeek API (OpenAI-compatible) to generate bilingual cards, cognitive breakdowns, and 12 true CET-6 words
- Updates data/latest.json, data/YYYY-MM-DD.json, data/index.json, data.js, AND embedded data in index.html
"""

import html
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PREFS_PATH = DATA_DIR / "preferences.json"
LATEST_PATH = DATA_DIR / "latest.json"
INDEX_PATH = DATA_DIR / "index.json"
DATA_JS_PATH = ROOT / "data.js"
INDEX_HTML_PATH = ROOT / "index.html"
ENV_PATH = ROOT / ".env"

BJT = timezone(timedelta(hours=8))

AUTHORITATIVE_FEEDS = {
    "v2g": [
        ("NREL News", "一手科研机构", "https://www.nrel.gov/news/rss/rss.xml"),
        ("Utility Dive", "权威能源行业媒体", "https://www.utilitydive.com/feeds/news/"),
        ("Energy-Storage.News", "权威储能行业媒体", "https://www.energy-storage.news/feed/"),
        ("CleanTechnica", "免费新能源媒体", "https://cleantechnica.com/feed/"),
    ],
    "finance": [
        ("Federal Reserve Press", "一手央行公告", "https://www.federalreserve.gov/feeds/press_all.xml"),
        ("CNBC Economy", "权威免费财经媒体", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258"),
        ("CNBC World", "权威国际新闻", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362"),
        ("IMF Blog", "一手国际机构", "https://www.imf.org/en/Blogs/rss"),
    ],
    "ai": [
        ("arXiv cs.AI", "一手学术预印本", "https://export.arxiv.org/rss/cs.AI"),
        ("OpenAI Blog", "一手官方博客", "https://openai.com/news/rss.xml"),
        ("Hugging Face Blog", "一手开源社区博客", "https://huggingface.co/blog/feed.xml"),
    ],
}

GITHUB_QUERIES = [
    ("能源/电池/V2G", "v2g OR microgrid OR battery-management OR power-system stars:>150"),
    ("AI工程与工具", "llm OR agent OR scientific-computing stars:>1000"),
    ("金融与量化分析", "quantitative-finance OR macro-economics OR portfolio stars:>500"),
]

USER_AGENT = "DailyCognitionBot/1.0 (+local)"


def load_dotenv() -> None:
    if not ENV_PATH.exists():
        return
    for raw_line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def http_get(url: str, headers: dict[str, str] | None = None, timeout: int = 18) -> bytes:
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers, method="GET")
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read()


def http_post_json(url: str, payload: dict[str, Any], headers: dict[str, str], timeout: int = 120) -> dict[str, Any]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req_headers = {"User-Agent": USER_AGENT, "Content-Type": "application/json"}
    req_headers.update(headers)
    req = urllib.request.Request(url, data=body, headers=req_headers, method="POST")
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))


def clean_html(text: str) -> str:
    text = html.unescape(text or "")
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:420]


def strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def parse_rss_or_atom(xml_bytes: bytes) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    root = ET.fromstring(xml_bytes)

    # RSS 2.0 / RDF items
    items = [el for el in root.iter() if strip_ns(el.tag).lower() in ("item", "entry")]
    for item in items[:6]:
        title = ""
        link = ""
        summary = ""
        pub = ""
        for child in item:
            name = strip_ns(child.tag).lower()
            text = (child.text or "").strip()
            if name == "title" and not title:
                title = clean_html(text)
            elif name == "link" and not link:
                href = child.attrib.get("href", "").strip()
                link = href or text
            elif name in ("description", "summary", "content") and not summary:
                summary = clean_html(text)
            elif name in ("pubdate", "published", "updated", "date") and not pub:
                pub = text[:25]
        if title and link:
            entries.append({"title": title, "link": link, "snippet": summary, "published": pub})
    return entries


def fetch_rss_candidates() -> dict[str, list[dict[str, Any]]]:
    candidates: dict[str, list[dict[str, Any]]] = {"v2g": [], "finance": [], "ai": []}
    for tab, feeds in AUTHORITATIVE_FEEDS.items():
        for source_name, source_tier, url in feeds:
            try:
                raw = http_get(url, timeout=16)
                for entry in parse_rss_or_atom(raw):
                    candidates[tab].append(
                        {
                            "sourceName": source_name,
                            "sourceTier": source_tier,
                            "url": entry["link"],
                            "title": entry["title"],
                            "snippet": entry["snippet"],
                            "published": entry["published"],
                        }
                    )
                print(f"  [OK] {source_name}")
            except Exception as exc:
                print(f"  [SKIP] {source_name}: {exc}")
    return candidates


def fetch_github_candidates() -> list[dict[str, Any]]:
    repos: list[dict[str, Any]] = []
    headers = {"Accept": "application/vnd.github+json"}
    gh_token = os.getenv("GITHUB_TOKEN", "").strip()
    if gh_token:
        headers["Authorization"] = f"Bearer {gh_token}"

    since = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
    for label, query in GITHUB_QUERIES:
        try:
            qs = urllib.parse.urlencode(
                {
                    "q": f"{query} pushed:>{since}",
                    "sort": "stars",
                    "order": "desc",
                    "per_page": 4,
                }
            )
            url = f"https://api.github.com/search/repositories?{qs}"
            data = json.loads(http_get(url, headers=headers, timeout=16).decode("utf-8"))
            for item in data.get("items", []):
                repos.append(
                    {
                        "categoryHint": label,
                        "repoFullName": item["full_name"],
                        "url": item["html_url"],
                        "repoLang": item.get("language") or "Multi",
                        "repoStars": f"{item.get('stargazers_count', 0):,}",
                        "description": clean_html(item.get("description") or ""),
                        "updatedAt": (item.get("pushed_at") or "")[:10],
                    }
                )
            print(f"  [OK] GitHub ({label})")
        except Exception as exc:
            print(f"  [SKIP] GitHub ({label}): {exc}")
    return repos


def load_preferences() -> dict[str, Any]:
    if PREFS_PATH.exists():
        return json.loads(PREFS_PATH.read_text(encoding="utf-8"))
    return {}


def build_prompt(
    now_bjt: datetime,
    prefs: dict[str, Any],
    rss_candidates: dict[str, list[dict[str, Any]]],
    gh_candidates: list[dict[str, Any]],
    target_tab: str = "all",
    exclude_urls: list[str] | None = None,
) -> str:
    today_iso = now_bjt.strftime("%Y-%m-%d")
    exclude_note = ""
    if exclude_urls:
        exclude_note = f"\n## Previously Shown URLs to AVOID repeating if possible:\n{json.dumps(exclude_urls[:24], ensure_ascii=False)}\n"

    if target_tab == "all":
        selection_rule = """1. Select EXACTLY 16 high-signal items total (4 distinct items PER tab so the reader can tap "换一批" inside each tab without affecting other tabs):
   - `v2g`: 4 items (prioritize V2G, bidirectional charging, battery degradation, industrial/campus microgrids, peak shaving, energy storage analytics)
   - `finance`: 4 items (mix of US-China economy / Fed / Nasdaq DCA / financial concepts AND major global geopolitical/economic shifts)
   - `ai`: 4 items (primary research, engineering efficiency, open-source models, AI for science/battery/systems)
   - `github`: 4 items (balanced across energy/V2G, AI engineering tools, and finance/quant—do NOT put all 4 in the same category; MUST include `repoFullName`, `repoLang`, `repoStars`)"""
    else:
        tab_hints = {
            "v2g": "4–6 items for tab `v2g` (V2G, bidirectional charging, battery degradation, industrial/campus microgrids, energy storage)",
            "finance": "4–6 items for tab `finance` (US-China economy, Fed, Nasdaq DCA, financial concepts, major global shifts)",
            "ai": "4–6 items for tab `ai` (primary AI research, engineering efficiency, open-source models, AI for science)",
            "github": "4–6 items for tab `github` (high-value open-source repos; MUST include `repoFullName`, `repoLang`, `repoStars`)",
        }
        selection_rule = f"1. ONLY generate items for tab `{target_tab}`: select {tab_hints.get(target_tab, '4–6 items')}."

    return f"""You are the Chief Editor of "Daily Cognition", a personal bilingual learning & cognition digest for a Chinese graduate student.

Today (Beijing Time): {today_iso}

## Reader Profile & Live Preferences
{json.dumps(prefs, ensure_ascii=False, indent=2)}
{exclude_note}
## Authoritative Free Candidate Sources (STRICTLY pick ONLY from these candidates; NEVER invent URLs or facts!)
### V2G & Energy Candidates
{json.dumps(rss_candidates["v2g"][:20], ensure_ascii=False)}

### Global Macro & US-China Finance Candidates
{json.dumps(rss_candidates["finance"][:20], ensure_ascii=False)}

### AI Research Candidates
{json.dumps(rss_candidates["ai"][:16], ensure_ascii=False)}

### GitHub Candidates
{json.dumps(gh_candidates[:15], ensure_ascii=False)}

## Editorial Requirements
{selection_rule}
2. Respect `prefWeights` and avoid anything matching `mutedReasons` or `dislikedTopics`. Make each item distinct—no duplicate stories.
3. For EVERY item:
   - `id`: unique id like `{target_tab if target_tab != 'all' else 'v2g'}-1`, `{target_tab if target_tab != 'all' else 'v2g'}-2`, etc.
   - `titleEn`: crisp, authoritative English headline (CET-6+ reading level)
   - `titleZh`: accurate, concise Chinese headline
   - `summaryEn`: 2–3 dense, well-crafted English sentences summarizing key facts/mechanisms
   - `summaryZh`: faithful Chinese translation
   - `insights`: array of 2 objects `{{ "label": "...", "text": "..." }}` in Chinese:
     - For `v2g`: 1st on technical/control route, 2nd on **厂区 V2G 可借鉴点**
     - For `finance`: 1st explaining **1 underlying financial/macro concept**, 2nd on **中美走势或纳指定投/资产配置视角**
     - For `ai`: 1st on core technical mechanism, 2nd on engineering/research impact
     - For `github`: 1st on core pain point solved, 2nd on tech stack & practical usage
   - `vocab`: 2–3 TRUE CET-6 level words that actually appear in `titleEn` or `summaryEn` (NO elementary words like "intelligence", "humanity", "system", "model").
   - `date`: real publication date in `YYYY-MM-DD` (fallback to `{today_iso}` if missing).
   - `url`: MUST be copied verbatim from the candidate list above.
4. `cet6Words`: consolidate EXACTLY 12 unique TRUE CET-6 words across the generated items (even number for 2-column layout), each with `word`, `ipa`, `pos`, `def`, `from`.

Return ONLY valid JSON matching this exact schema (no markdown fences):
{{
  "items": [
    {{
      "id": "v2g-1",
      "tab": "v2g",
      "date": "{today_iso}",
      "subtopic": "厂区微网",
      "sourceName": "...",
      "sourceTier": "...",
      "url": "https://...",
      "titleEn": "...",
      "titleZh": "...",
      "summaryEn": "...",
      "summaryZh": "...",
      "insights": [
        {{"label": "...", "text": "..."}},
        {{"label": "...", "text": "..."}}
      ],
      "vocab": [
        {{"word": "...", "ipa": "/.../", "pos": "n.", "def": "..."}}
      ],
      "tags": ["...", "..."]
    }}
  ],
  "cet6Words": [
    {{"word": "...", "ipa": "/.../", "pos": "adj.", "def": "...", "from": "V2G 方案"}}
  ]
}}
"""


def call_llm(prompt: str) -> tuple[dict[str, Any], dict[str, Any]]:
    api_key = (os.getenv("DEEPSEEK_API_KEY") or os.getenv("LLM_API_KEY") or "").strip()
    if not api_key or api_key.startswith("sk-your"):
        raise RuntimeError(
            "未检测到 DEEPSEEK_API_KEY！请先复制 .env.example 为 .env，并填入你的 DeepSeek API Key。"
        )

    base_url = (os.getenv("LLM_BASE_URL") or "https://api.deepseek.com/v1").rstrip("/")
    model = os.getenv("LLM_MODEL") or "deepseek-chat"

    print(f"[INFO] Calling LLM ({model} @ {base_url}) ...")
    last_err: Exception | None = None
    for attempt in range(1, 3):
        try:
            res = http_post_json(
                f"{base_url}/chat/completions",
                payload={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": "You output strictly valid, compact JSON without markdown fences."},
                        {"role": "user", "content": prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "max_tokens": 8192,
                    "temperature": 0.3,
                },
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=150,
            )
            usage = res.get("usage") or {}
            content = res["choices"][0]["message"]["content"].strip()
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.S)
            return json.loads(content), usage
        except Exception as exc:
            last_err = exc
            print(f"[WARN] LLM attempt {attempt} failed: {exc}")
    raise RuntimeError(f"LLM failed after retries: {last_err}")


def fetch_deepseek_balance(now_bjt: datetime, usage: dict[str, Any]) -> dict[str, Any] | None:
    api_key = (os.getenv("DEEPSEEK_API_KEY") or os.getenv("LLM_API_KEY") or "").strip()
    base_url = (os.getenv("LLM_BASE_URL") or "https://api.deepseek.com/v1").rstrip("/")
    if not api_key or "deepseek.com" not in base_url:
        return None
    try:
        raw = http_get(
            "https://api.deepseek.com/user/balance",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            timeout=15,
        )
        data = json.loads(raw.decode("utf-8"))
        infos = data.get("balance_infos") or []
        cny_info = next((b for b in infos if b.get("currency") == "CNY"), infos[0] if infos else None)
        balance_val = float(cny_info.get("total_balance", 0)) if cny_info else 0.0
        currency = cny_info.get("currency", "CNY") if cny_info else "CNY"
        threshold = 1.0
        print(f"[INFO] DeepSeek balance: {currency} {balance_val:.2f}")
        return {
            "provider": "DeepSeek",
            "currency": currency,
            "balance": round(balance_val, 2),
            "isAvailable": bool(data.get("is_available", True)),
            "lowBalanceThreshold": threshold,
            "isLowBalance": (balance_val <= threshold) or (not bool(data.get("is_available", True))),
            "lastRunTokens": int(usage.get("total_tokens", 0)),
            "promptTokens": int(usage.get("prompt_tokens", 0)),
            "completionTokens": int(usage.get("completion_tokens", 0)),
            "checkedAt": now_bjt.strftime("%Y-%m-%d %H:%M"),
        }
    except Exception as exc:
        print(f"[WARN] Failed to fetch DeepSeek balance: {exc}")
        return None


def sync_embedded_html(digest: dict[str, Any]) -> None:
    """Keep data.js AND single-file index.html in sync so local file:// double-click always shows latest digest."""
    js_payload = "window.DIGEST_DATA = " + json.dumps(digest, ensure_ascii=False, indent=2) + ";\n"
    DATA_JS_PATH.write_text(js_payload, encoding="utf-8")

    if not INDEX_HTML_PATH.exists():
        return
    html_text = INDEX_HTML_PATH.read_text(encoding="utf-8")
    marker_start = "/*__DIGEST_DATA_START__*/"
    marker_end = "/*__DIGEST_DATA_END__*/"
    replacement = f"{marker_start}\n{js_payload}{marker_end}"

    if marker_start in html_text and marker_end in html_text:
        new_html = re.sub(
            re.escape(marker_start) + r"[\s\S]*?" + re.escape(marker_end),
            lambda _: replacement,
            html_text,
            count=1,
        )
    else:
        # First-time fallback: replace the first <script> block containing window.DIGEST_DATA
        new_html = re.sub(
            r"<script>[\s\S]*?window\.DIGEST_DATA[\s\S]*?</script>",
            lambda _: f"<script>\n{replacement}\n</script>",
            html_text,
            count=1,
        )
    INDEX_HTML_PATH.write_text(new_html, encoding="utf-8")


def main() -> None:
    load_dotenv()
    now_bjt = datetime.now(BJT)
    today_iso = now_bjt.strftime("%Y-%m-%d")
    weekdays_zh = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]

    target_tab = (os.getenv("TARGET_TAB") or "all").strip().lower()
    if target_tab not in ("all", "v2g", "finance", "ai", "github"):
        target_tab = "all"
    event_name = (os.getenv("EVENT_NAME") or "manual").strip().lower()

    print(f"=== Daily Cognition 自动更新 ({today_iso} BJT | target={target_tab} | event={event_name}) ===")
    prefs = load_preferences()
    base_meta = json.loads(LATEST_PATH.read_text(encoding="utf-8")) if LATEST_PATH.exists() else {}

    # Idempotency guard for staggered backup cron: never charge DeepSeek twice on the same morning
    if event_name == "schedule" and target_tab == "all" and base_meta.get("date") == today_iso:
        print(f"[INFO] 今日 ({today_iso}) 内容已更新完毕，备份定时任务自动跳过，不重复消耗 API。")
        return

    print("[1/3] 正在从权威免费一手源抓取最新资讯...")
    existing_items = base_meta.get("items") or []
    exclude_urls = [i.get("url") for i in existing_items if i.get("tab") == target_tab and i.get("url")] if target_tab != "all" else []

    rss_candidates = fetch_rss_candidates()
    gh_candidates = fetch_github_candidates()

    total_candidates = sum(len(v) for v in rss_candidates.values()) + len(gh_candidates)
    print(f"[INFO] 共获取 {total_candidates} 条权威候选内容。")
    if total_candidates == 0:
        raise RuntimeError("未能从任何权威信源拉取到内容，请检查当前网络连接或代理设置。")

    print("[2/3] 正在调用 DeepSeek 生成双语摘要、认知拆解与真·六级词汇...")
    prompt = build_prompt(now_bjt, prefs, rss_candidates, gh_candidates, target_tab=target_tab, exclude_urls=exclude_urls)
    generated, usage = call_llm(prompt)
    api_usage = fetch_deepseek_balance(now_bjt, usage)

    if target_tab == "all":
        final_items = generated["items"]
        final_words = generated["cet6Words"][:12]
    else:
        kept_other_tabs = [i for i in existing_items if i.get("tab") != target_tab]
        new_tab_items = [i for i in generated["items"] if i.get("tab") == target_tab] or generated["items"]
        final_items = kept_other_tabs + new_tab_items
        final_words = base_meta.get("cet6Words") or generated["cet6Words"][:12]

    digest = {
        "updatedAt": now_bjt.strftime("%Y-%m-%d %H:%M"),
        "date": today_iso,
        "dateLabelEn": now_bjt.strftime("%A, %B %d, %Y"),
        "dateLabelZh": f"{now_bjt.year}年{now_bjt.month}月{now_bjt.day}日 · {weekdays_zh[now_bjt.weekday()]}",
        "cet6ExamDate": base_meta.get("cet6ExamDate", "2027-06-12"),
        "tabs": base_meta.get("tabs", []),
        "dislikeReasons": base_meta.get(
            "dislikeReasons",
            ["内容太浅", "非厂区 V2G 场景", "太偏短线新闻", "过于硬核", "与我方向无关"],
        ),
        "apiUsage": api_usage or base_meta.get("apiUsage"),
        "items": final_items,
        "cet6Words": final_words[:12],
    }

    if len(digest["cet6Words"]) % 2 == 1:
        digest["cet6Words"] = digest["cet6Words"][:-1]

    print("[3/3] 正在写入本地数据并同步更新 index.html ...")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    archive_path = DATA_DIR / f"{today_iso}.json"
    archive_path.write_text(json.dumps(digest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    LATEST_PATH.write_text(json.dumps(digest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    index_data = json.loads(INDEX_PATH.read_text(encoding="utf-8")) if INDEX_PATH.exists() else {"dates": []}
    dates = [d for d in index_data.get("dates", []) if d != today_iso]
    dates.insert(0, today_iso)
    INDEX_PATH.write_text(json.dumps({"dates": dates[:14]}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    sync_embedded_html(digest)
    print(f"[SUCCESS] 更新完成！共生成 {len(digest['items'])} 条精选内容和 {len(digest['cet6Words'])} 个六级词。")
    print(f"          直接刷新浏览器中的 index.html 即可查看最新一期。")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[ERROR] {e}", file=sys.stderr)
        sys.exit(1)
