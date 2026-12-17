function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function createHTMLResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=UTF-8',
      'Cache-Control': 'public, max-age=120, s-maxage=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    }
  });
}

export async function onRequest({ params }) {
  const id = String(params.id || '');

  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
    return createHTMLResponse(
      '<!doctype html><html><head><title>AURUM activity unavailable</title></head><body><h1>This activity is unavailable.</h1></body></html>',
      404
    );
  }

  const canonicalURL =
    `https://tryaurum.store/share/ledger/${encodeURIComponent(id)}`;

  try {
    const response = await fetch(
      `https://aurum-api.futurestack001.workers.dev/api/ledger/activities/${encodeURIComponent(id)}/share-preview`,
      {
        headers: {
          'Accept': 'application/json'
        }
      }
    );

    if (!response.ok) {
      return createHTMLResponse(`
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Activity unavailable | AURUM</title>
            <meta name="robots" content="noindex">
          </head>
          <body>
            <main>
              <h1>This activity is unavailable.</h1>
              <p>It may have been removed or may no longer be publicly shareable.</p>
              <a href="https://tryaurum.store">Discover AURUM</a>
            </main>
          </body>
        </html>
      `, 404);
    }

    const data = await response.json();
    const preview = data.preview;

    if (!preview || String(preview.id) !== id) {
      throw new Error('Invalid preview response.');
    }

    const title = `${preview.title} | AURUM`;
    const description = [
      preview.activity_label,
      `By ${preview.author_name}.`,
      preview.excerpt,
      'Discover the full activity on AURUM.'
    ].filter(Boolean).join(' ');

    const imageURL = 'https://tryaurum.store/og-image.png';

    const appURL =
      `https://tryaurum.store/app.html?activity=${encodeURIComponent(id)}`;

    const safeTitle = escapeHTML(title);
    const safeDescription = escapeHTML(description);
    const safeURL = escapeHTML(canonicalURL);
    const safeImage = escapeHTML(imageURL);
    const safeAppURL = escapeHTML(appURL);
    const safeAuthor = escapeHTML(preview.author_name);
    const safeType = escapeHTML(preview.activity_label);
    const safeExcerpt = escapeHTML(preview.excerpt);

    return createHTMLResponse(`
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">

          <title>${safeTitle}</title>
          <meta name="description" content="${safeDescription}">
          <link rel="canonical" href="${safeURL}">

          <meta property="og:type" content="website">
          <meta property="og:site_name" content="AURUM">
          <meta property="og:title" content="${safeTitle}">
          <meta property="og:description" content="${safeDescription}">
          <meta property="og:image" content="${safeImage}">
          <meta property="og:image:alt" content="AURUM — Discover meaningful activity">
          <meta property="og:url" content="${safeURL}">

          <meta name="twitter:card" content="summary_large_image">
          <meta name="twitter:title" content="${safeTitle}">
          <meta name="twitter:description" content="${safeDescription}">
          <meta name="twitter:image" content="${safeImage}">

          <meta name="theme-color" content="#101010">

          <style>
            * { box-sizing: border-box; }

            body {
              margin: 0;
              min-height: 100vh;
              display: grid;
              place-items: center;
              padding: 24px;
              background: #101010;
              color: #f5f1e8;
              font-family: Arial, sans-serif;
            }

            main {
              width: 100%;
              max-width: 620px;
              padding: 34px;
              border: 1px solid #393329;
              border-radius: 20px;
              background: #191919;
            }

            .brand {
              color: #d8b45a;
              font-size: 13px;
              font-weight: 800;
              letter-spacing: .2em;
            }

            .type {
              margin-top: 30px;
              color: #d8b45a;
              font-size: 12px;
              font-weight: 700;
              text-transform: uppercase;
            }

            h1 {
              margin: 12px 0;
              font-size: clamp(25px, 6vw, 38px);
              line-height: 1.2;
            }

            .author {
              color: #c5b991;
              font-size: 14px;
            }

            .excerpt {
              margin-top: 22px;
              color: #c5c5c5;
              line-height: 1.8;
              overflow-wrap: anywhere;
            }

            .notice {
              margin-top: 26px;
              color: #999;
              font-size: 13px;
              line-height: 1.6;
            }

            a {
              display: inline-block;
              margin-top: 24px;
              padding: 14px 22px;
              border-radius: 999px;
              background: #d8b45a;
              color: #17130b;
              font-weight: 800;
              text-decoration: none;
            }
          </style>
        </head>

        <body>
          <main>
            <div class="brand">✦ AURUM</div>

            <div class="type">${safeType}</div>

            <h1>${safeTitle}</h1>

            <div class="author">
              Shared by ${safeAuthor}
              ${preview.author_verified ? ' · Verified' : ''}
            </div>

            <p class="excerpt">${safeExcerpt}</p>

            <p class="notice">
              This is a preview. Join AURUM or sign in to discover
              the full activity and engage with the community.
            </p>

            <a href="${safeAppURL}">
              Continue to AURUM →
            </a>
          </main>
        </body>
      </html>
    `);

  } catch (error) {
    console.error('AURUM external share page error:', error);

    return createHTMLResponse(`
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="UTF-8">
          <title>AURUM | Activity unavailable</title>
        </head>
        <body>
          <h1>We couldn't load this activity preview.</h1>
          <a href="https://tryaurum.store">Visit AURUM</a>
        </body>
      </html>
    `, 503);
  }
}
