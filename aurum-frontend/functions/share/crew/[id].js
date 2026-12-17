function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function htmlResponse(html, status = 200) {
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
    return htmlResponse(
      '<!doctype html><html><head><title>Crew unavailable | AURUM</title></head><body><h1>This Crew is unavailable.</h1></body></html>',
      404
    );
  }

  const canonicalURL =
    `https://tryaurum.store/share/crew/${encodeURIComponent(id)}`;

  try {
    const response = await fetch(
      `https://aurum-api.futurestack001.workers.dev/api/crews/${encodeURIComponent(id)}/share-preview`,
      {
        headers: {
          Accept: 'application/json'
        }
      }
    );

    if (!response.ok) {
      return htmlResponse(`
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="robots" content="noindex">
            <title>Crew unavailable | AURUM</title>
          </head>
          <body>
            <h1>This Crew is unavailable.</h1>
            <p>It may have been removed or is no longer publicly shareable.</p>
            <a href="https://tryaurum.store">Discover AURUM</a>
          </body>
        </html>
      `, 404);
    }

    const data = await response.json();
    const preview = data.preview;

    if (!preview || String(preview.id) !== id) {
      throw new Error('Invalid Crew preview response.');
    }

    const title = `${preview.name} | AURUM Crew`;

    const description = [
      preview.tagline,
      preview.excerpt,
      `A professional Crew on AURUM.`,
      'Discover the full Crew profile on AURUM.'
    ].filter(Boolean).join(' ').slice(0, 300);

    const imageURL =
      preview.banner_url ||
      preview.logo_url ||
      'https://tryaurum.store/og-image.png';

    const appURL =
      `https://tryaurum.store/app.html?crew=${encodeURIComponent(id)}`;

    const safeTitle = escapeHTML(title);
    const safeDescription = escapeHTML(description);
    const safeURL = escapeHTML(canonicalURL);
    const safeImage = escapeHTML(imageURL);
    const safeAppURL = escapeHTML(appURL);
    const safeName = escapeHTML(preview.name);
    const safeCreator = escapeHTML(preview.creator_name);
    const safeExcerpt = escapeHTML(preview.excerpt);

    return htmlResponse(`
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

            .cover {
              width: 100%;
              max-height: 260px;
              margin-top: 26px;
              border-radius: 14px;
              object-fit: cover;
            }

            .eyebrow {
              margin-top: 26px;
              color: #d8b45a;
              font-size: 12px;
              font-weight: 700;
              letter-spacing: .15em;
              text-transform: uppercase;
            }

            h1 {
              margin: 12px 0;
              font-size: clamp(27px, 6vw, 40px);
              line-height: 1.2;
            }

            .creator {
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

            .cta {
              display: inline-block;
              margin-top: 24px;
              padding: 14px 22px;
              border-radius: 10px;
              background: #d8b45a;
              color: #151515;
              font-weight: 800;
              text-decoration: none;
            }

            footer {
              margin-top: 28px;
              color: #777;
              font-size: 12px;
            }
          </style>
        </head>

        <body>
          <main>
            <div class="brand">AURUM</div>

            ${safeImage !== 'https://tryaurum.store/og-image.png'
              ? `<img class="cover" src="${safeImage}" alt="">`
              : ''}

            <div class="eyebrow">Professional Crew</div>

            <h1>${safeName}</h1>

            <p class="creator">
              Created by ${safeCreator}
            </p>

            <div class="excerpt">
              ${safeExcerpt}
            </div>

            <p class="notice">
              You're viewing a limited preview.
              Discover the full professional Crew profile,
              portfolio and team experience inside AURUM.
            </p>

            <a class="cta" href="${safeAppURL}">
              Explore this Crew on AURUM →
            </a>

            <footer>
              AURUM — Beyond the Horizon of Logic.
            </footer>
          </main>
        </body>
      </html>
    `);

  } catch (error) {
    console.error('Crew share page error:', error);

    return htmlResponse(`
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="UTF-8">
          <title>AURUM Crew</title>
        </head>
        <body>
          <h1>Unable to load this Crew preview.</h1>
          <a href="https://tryaurum.store">Visit AURUM</a>
        </body>
      </html>
    `, 503);
  }
}
