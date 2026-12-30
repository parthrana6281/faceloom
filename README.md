# Faceloom

Find every photo a face appears in. Add one photo of a face, then add your own photos or a folder, and Faceloom ranks every match from 0 to 100.

Built by **Parth Rana**.

It also has a **Check a suspicious profile** page: add the pictures from a dating or social profile, see whether they look like one person, and get clear next steps.

Everything runs in the visitor's browser. There is no server, no account, no payment, and no photo is ever uploaded.

## What it does

- Finds every clear face in each photo, including group photos
- Accepts up to 10 photos of the person you're looking for and averages them, for steadier scores
- Scores each face against the one you picked: Strong, Likely or Possible
- Shows two faces side by side with 68 mapped points
- Groups all your photos by person in the Everyone view
- Copies the results as a list you can paste into a spreadsheet
- Includes computer-made example faces, so you can try it without any photos

### Check a suspicious profile

- Compares 2 to 40 pictures or screenshots and sorts them into look alike, hard to call, and look like somebody else
- Handles group photos, repeated pictures, tight portraits and small faces in tall screenshots
- Walks through a TinEye search, a live video call and what not to send
- Has a warning-sign checklist, reporting links and a summary to copy into a report
- Never names anyone or looks anyone up

You can link straight to it by adding `#check-a-profile` to the address.

## How accurate it is

Tested on 400 photos of 40 people from the AT&T Database of Faces (credit: AT&T Laboratories Cambridge; the photos are not included here). 399 of the 400 were readable. The verdicts below come from thousands of random sets drawn from those photos.

| Pictures added | Result |
| --- | --- |
| All of one person | "One person" about 97 to 98% of the time, "hard to call" the rest. None were called different people |
| Two pictures of two different people | "Different" 97%, "hard to call" 3%, wrongly matched about 1 in 1,000 |

Those are clear, front-facing studio photos of a small group of people. Expect more mistakes with poor light, side views, filters, children, relatives, and groups of people the photos don't represent well. A match never proves a profile is genuine: pictures can be stolen or made by AI.

## Put it online with GitHub Pages

1. Create a new repository on GitHub.
2. Unzip the download, open the `faceloom` folder, and select everything inside it.
3. In the repository, choose **Add file**, then **Upload files**, and drag the selected files in. `index.html` must be at the top level of the repository, not inside another folder.
4. Choose **Commit changes** and wait for the upload to finish. It is about 18 MB.
5. Open **Settings**, then **Pages**. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, and save.
6. After a few minutes the site is live at `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`.

On a free GitHub plan the repository has to be public for Pages to work.

## Run it on your computer

Opening `index.html` with a double click shows the page, but browsers block the matching engine from loading that way. Start a small local server in this folder instead:

```bash
python3 -m http.server 8000
```

On Windows, use `py -m http.server 8000`. Then open <http://localhost:8000>.

There is nothing to install and no build step.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The page, its text and its styles |
| `app.js` | Reading photos, scoring, results and controls |
| `profile.js` | The Check a suspicious profile page and how it decides |
| `sculpt.js` | Draws the thread portrait and the example faces from formulas |
| `favicon.svg` | The browser tab icon |
| `vendor/face-api.js` | Open-source face matching library, version 1.7.15 |
| `models/` | The trained model files the library uses |
| `THIRD-PARTY-LICENSES.txt` | Licences for the library. Keep this file in the project |

## Change it

- **Name:** search for `Faceloom` in `index.html` and `app.js`.
- **Colours:** edit the values in the `:root` block near the top of `index.html`.
- **How strict the scores are:** edit `CURVE` near the top of `app.js`. A score of 50 sits at a faceprint distance of 0.5, which is stricter than the library's usual 0.6.

## Privacy and responsible use

Photos, faceprints and results stay in the browser tab and are cleared when it closes. The page loads its fonts from Google Fonts, which is the only outside service it contacts.

A score measures how alike two faces look. It is not proof of identity. Faceloom searches only the photos a visitor adds. It is not made for identifying strangers, or for decisions about hiring, renting, lending, insurance or policing.

Some places have strict rules on face data, including Illinois (BIPA) and the European Union (GDPR). Get legal advice before you offer this to the public.

## Credits

- [face-api](https://github.com/vladmandic/face-api) by Vladimir Mandic, MIT licence, based on face-api.js by Vincent Mühler
- [TensorFlow.js](https://github.com/tensorflow/tfjs), Apache 2.0 licence, included inside the library
- Typefaces: Familjen Grotesk and Atkinson Hyperlegible, from Google Fonts
