# Project rules

- This is the Dream Events website (https://www.dreamevents.com.lk), a static HTML/CSS/JS site hosted on Vercel. Forms use Supabase, Resend and Cloudflare Turnstile.
- Keep the existing design, fonts, colours and animation style. Reuse existing CSS classes and components.
- Optimize for iOS/iPadOS and macOS, especially Safari: use responsive layouts, accessible touch targets, safe-area insets where needed, and avoid unsupported browser-specific APIs; verify mobile and desktop breakpoints.
- Use the business details I have already given you. Never invent facts, reviews or testimonials. Only if a fact is still missing, write TODO: <what is needed>.
- Every indexable page needs: unique <title> (under 60 characters), unique meta description (120-160 characters), one H1, self-referencing canonical, Open Graph and Twitter tags with og:image and alt text.
- Internal links go to clean root-relative URLs (/packages, not /packages.html or /index.html). The homepage link is always "/".
- Link text must be descriptive. Do not use arrow-only or repeated generic anchors like "Let's talk".
- Images need descriptive alt text, width and height attributes, and loading="lazy" unless above the fold.
- Do not add third-party scripts or trackers without asking, and note any change that needs a privacy policy update.
- After each change, list the files changed and anything I must do manually.