#!/usr/bin/env python3
"""Publish official NHL article links and optional source thumbnail URLs."""
import json
import re
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from html import unescape
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

ROOT = "https://www.nhl.com"
SOURCES = [("cs", ROOT + "/cs/news/"), ("en", ROOT + "/news/")]
RESTRICTED = re.compile(r"betting|sportsbook|wager|\bodds\b|\bprops\b|\bparlay\b|gambling|casino|sázk|sázen|kurzy", re.I)

def permitted(article):
    return not RESTRICTED.search(" ".join(str(article.get(k, "")) for k in ("title", "headline", "description", "url")))

class NewsLinks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.href = None
        self.parts = []
        self.items = []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href", "")
            self.parts = []
    def handle_data(self, data):
        if self.href is not None:
            self.parts.append(data)
    def handle_endtag(self, tag):
        if tag != "a" or self.href is None:
            return
        title = re.sub(r"\s+", " ", " ".join(self.parts)).strip()
        self.items.append((self.href, title))
        self.href = None
        self.parts = []

class ArticleMeta(HTMLParser):
    def __init__(self):
        super().__init__()
        self.values = {}
        self.in_jsonld = False
        self.jsonld = []
        self.blocks = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("type", "").lower() == "application/ld+json":
            self.in_jsonld = True
            self.jsonld = []
        if tag != "meta":
            return
        key = (attrs.get("property") or attrs.get("name") or "").lower()
        if key in ("article:published_time", "og:title", "og:description", "description", "og:image", "og:image:secure_url"):
            self.values[key] = attrs.get("content", "")
    def handle_data(self, data):
        if self.in_jsonld:
            self.jsonld.append(data)
    def handle_endtag(self, tag):
        if tag == "script" and self.in_jsonld:
            self.blocks.append("".join(self.jsonld))
            self.in_jsonld = False

def allowed_image(value, article_url):
    """Allow only public HTTPS URLs on known official NHL image hosts."""
    if isinstance(value, dict):
        value = value.get("url") or value.get("contentUrl")
    if isinstance(value, list):
        return next((candidate for item in value if (candidate := allowed_image(item, article_url))), "")
    if not isinstance(value, str) or not value.strip():
        return ""
    try:
        candidate = urljoin(article_url, unescape(value.strip()))
        parsed = urlparse(candidate)
        if (parsed.scheme == "https" and parsed.netloc in
                ("media.d3.nhle.com", "assets.nhle.com", "www.nhl.com", "nhl.com")
                and parsed.path and not re.search(r'[\s\\<>"\']', candidate)):
            return candidate
    except ValueError:
        pass
    return ""

def fetch_metadata(url):
    req = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
    with urlopen(req, timeout=10) as resp:
        content = resp.read(1_500_000).decode("utf-8", "replace")
    parser = ArticleMeta()
    parser.feed(content)
    values = parser.values
    result = {}
    for block in parser.blocks:
        try:
            tree = json.loads(block)
        except (ValueError, TypeError):
            continue
        stack = [tree]
        while stack:
            node = stack.pop()
            if isinstance(node, list):
                stack.extend(node)
            elif isinstance(node, dict):
                kind = node.get("@type", [])
                kinds = [kind] if isinstance(kind, str) else kind if isinstance(kind, list) else []
                if any(k in ("NewsArticle", "Article", "BlogPosting") for k in kinds):
                    for source_key, target_key in (("headline", "headline"), ("description", "description"), ("datePublished", "publishedAt")):
                        if isinstance(node.get(source_key), str) and node[source_key].strip():
                            result[target_key] = unescape(node[source_key]).strip()
                    image = allowed_image(node.get("image"), url)
                    if image and not result.get("imageUrl"):
                        result["imageUrl"] = image
                stack.extend(v for v in node.values() if isinstance(v, (list, dict)))
    published = result.get("publishedAt") or values.get("article:published_time", "")
    if published:
        try:
            parsed = datetime.fromisoformat(published.replace("Z", "+00:00"))
            if parsed.tzinfo:
                result["publishedAt"] = parsed.isoformat()
        except ValueError:
            pass
    if values.get("og:title") and not result.get("headline"):
        result["headline"] = unescape(values["og:title"]).strip()
    description = values.get("description") or values.get("og:description")
    if description and not result.get("description"):
        result["description"] = unescape(description).strip()
    if not result.get("imageUrl"):
        image = allowed_image(values.get("og:image:secure_url"), url) or allowed_image(values.get("og:image"), url)
        if image:
            result["imageUrl"] = image
    return result

def load(language, source):
    req = Request(source, headers={"User-Agent": "Mozilla/5.0 (compatible; BangerNHLNews/1.0)", "Accept": "text/html"})
    with urlopen(req, timeout=18) as resp:
        html = resp.read(4_000_000).decode("utf-8", "replace")
    parser = NewsLinks()
    parser.feed(html)
    out = []
    seen = set()
    for href, title in parser.items:
        url = urljoin(source, href).split("#")[0].split("?")[0]
        parsed = urlparse(url)
        if parsed.netloc not in ("www.nhl.com", "nhl.com"):
            continue
        prefix = "/cs/news/" if language == "cs" else "/news/"
        if not parsed.path.startswith(prefix) or parsed.path == prefix:
            continue
        if len(title) < 15 or len(title) > 190 or url in seen or RESTRICTED.search(title + " " + url):
            continue
        seen.add(url)
        out.append({"title": title, "url": url, "language": language, "source": "NHL.com"})
        if len(out) >= 40:
            break
    return out

def main():
    path = Path("nhl_news.json")
    old = {}
    if path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            pass
    articles = []
    successes = 0
    old_by_url = {a.get('url'): a for a in old.get('articles', []) if a.get('url')}
    for language, source in SOURCES:
        try:
            found = load(language, source)
            print(f"{language}: {len(found)} links")
            if found:
                successes += 1
                def enrich(article):
                    previous = old_by_url.get(article['url'], {})
                    article.update({key: previous[key] for key in ('headline', 'description', 'publishedAt') if previous.get(key)})
                    image = allowed_image(previous.get('imageUrl'), article['url'])
                    if image:
                        article['imageUrl'] = image
                    checked = previous.get('imageCheckedAt')
                    if checked:
                        article['imageCheckedAt'] = checked
                    try:
                        recent = bool(checked) and 0 <= (datetime.now(timezone.utc) - datetime.fromisoformat(checked)).total_seconds() < 86400
                    except (ValueError, TypeError):
                        recent = False
                    if not article.get('publishedAt') or not article.get('headline') or (not article.get('imageUrl') and not recent):
                        try:
                            article.update(fetch_metadata(article['url']))
                            article['imageCheckedAt'] = datetime.now(timezone.utc).isoformat()
                        except Exception as exc:
                            print(f"Metadata unavailable: {article['url']} ({exc})")
                    return article
                with ThreadPoolExecutor(max_workers=6) as pool:
                    articles.extend(a for a in pool.map(enrich, found) if permitted(a))
            else:
                articles.extend(a for a in old.get("articles", []) if a.get("language") == language)
        except Exception as exc:
            print(f"{language}: source unavailable ({exc})")
            articles.extend(a for a in old.get("articles", []) if a.get("language") == language)
    articles = [a for a in articles if permitted(a)]
    if not articles or not successes:
        print("No articles; preserving existing file")
        return
    data = {"updatedAt": datetime.now(timezone.utc).isoformat(), "articles": articles[:80]}
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Published {len(data['articles'])} article links")

if __name__ == "__main__":
    main()
