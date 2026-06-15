let selectedFormat = 'bibtex';

// Handle Tab Switching visually and drive CSS rules via body attribute
document.querySelectorAll('.format-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.format-btn').forEach(b => b.classList.remove('active'));
    e.target.classList.add('active');
    selectedFormat = e.target.getAttribute('data-format');
    document.body.setAttribute('data-active-tab', selectedFormat);
  });
});

document.getElementById('actionBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  // Read acronym configurations separated from code
  let acronyms = [];
  try {
    const configUrl = chrome.runtime.getURL('acronyms.json');
    const configResponse = await fetch(configUrl);
    acronyms = await configResponse.json();
  } catch (error) {
    console.warn("Could not load acronyms.json dataset configuration.", error);
  }

  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractPageData
  }, async (results) => {
    if (!results || !results[0]) return;

    const meta = results[0].result;

    // Fetch pages asynchronously from the background export file if missing from main view
    if (!meta.pages && meta.exportBibUrl) {
      try {
        const response = await fetch(meta.exportBibUrl);
        const text = await response.text();
        const pageMatch = text.match(/pages\s*=\s*[\{\"]([^\"\}]+)[\}\"]/i);
        if (pageMatch && pageMatch[1]) {
          meta.pages = pageMatch[1].replace('–', '--').replace('—', '--');
        }
      } catch (err) { console.warn("Could not background-fetch pages:", err); }
    }

    const pageInput = document.getElementById('pageRange');

    // Toggle input visibility only if pages are completely missing
    if (!meta.pages) {
      document.body.classList.add('show-page-input');
      // Intelligently maps standard hyphens to double dashes natively on the spot
      meta.pages = pageInput.value ? pageInput.value.replace(/-+/g, '--').replace('–', '--') : "??--??";
    } else {
      document.body.classList.remove('show-page-input');
      pageInput.value = meta.pages.replace('--', '–');
    }

    // Normalize initial capitals to modern Sentence Case
    let baseSentenceTitle = meta.rawTitle.trim().replace(/[\s\u00A0]+/g, ' ');
    baseSentenceTitle = baseSentenceTitle.charAt(0).toUpperCase() + baseSentenceTitle.slice(1).toLowerCase();

    // Apply acronym transformations locally using the JSON configuration list
    meta.protectedTitle = applyAcronyms(baseSentenceTitle, acronyms, true);  
    meta.plainTextTitle = applyAcronyms(baseSentenceTitle, acronyms, false); 

    let plainTextOutput = "";
    let htmlOutput = null;

    if (selectedFormat === 'bibtex') {
      plainTextOutput = buildBibTeX(meta, tab.url);
    } else if (selectedFormat === 'bibitem') {
      plainTextOutput = buildBibitem(meta);
    } else if (selectedFormat === 'word') {
      const refIndex = parseInt(document.getElementById('refNumber').value, 10) || 1;
      if (document.body.classList.contains('show-page-input') && pageInput.value) {
        meta.pages = pageInput.value.replace(/-+/g, '--').replace('–', '--');
      }
      
      const wordData = buildWordCitation(meta, refIndex);
      plainTextOutput = wordData.plain;
      htmlOutput = wordData.html;
    }

    document.getElementById('output').value = plainTextOutput;

    // Clipboard routing matrix
    try {
      if (selectedFormat === 'word' && htmlOutput) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([plainTextOutput], { type: 'text/plain' }),
            'text/html': new Blob([htmlOutput], { type: 'text/html' })
          })
        ]);
      } else {
        await navigator.clipboard.writeText(plainTextOutput);
      }
      const status = document.getElementById('status');
      status.style.opacity = '1';
      setTimeout(() => { status.style.opacity = '0'; }, 1500);
    } catch (err) { console.error("Clipboard write blocked:", err); }
  });
});

function applyAcronyms(titleString, acronymsList, useBraces) {
  let modifiedTitle = titleString;
  acronymsList.forEach(acronym => {
    const regex = new RegExp(`\\b${acronym}\\b`, 'gi');
    const replacement = useBraces ? `{${acronym}}` : acronym;
    modifiedTitle = modifiedTitle.replace(regex, replacement);
  });
  return modifiedTitle;
}

/* ==========================================================================
   FORMAT ASSEMBLER LOOPS
   ========================================================================= */
function buildBibTeX(meta, tabUrl) {
  let bibtex = `@InProceedings{${meta.citeKey},\n`;
  bibtex += `  author       = {${meta.cleanAuthors.join(' and ')}},\n`;
  bibtex += `  title        = {${meta.protectedTitle}},\n`;
  bibtex += `  booktitle    = {${meta.shortBooktitle}},\n`;
  if (meta.venue)   bibtex += `  venue        = {${meta.venue}},\n`;
  if (meta.monthNumeric) bibtex += `  month        = {${meta.monthNumeric}},\n`; 
  if (meta.year)    bibtex += `  year         = {${meta.year}},\n`;
  if (meta.pages)   bibtex += `  pages        = {${meta.pages}},\n`;
  if (meta.paperId) bibtex += `  paper        = {${meta.paperId}},\n`;
  if (meta.cleanDoi) bibtex += `  doi          = {${meta.cleanDoi}},\n`;
  bibtex += `  url          = {${tabUrl}}\n}`;
  return bibtex;
}

function buildBibitem(meta) {
  let bibitem = `\\bibitem{${meta.citeKey}}\n`;
  bibitem += `  ${meta.cleanAuthors.join(', ')}, `;
  bibitem += `“${meta.plainTextTitle}”, `;
  bibitem += `in \\emph{${meta.shortBooktitle}}, ${meta.venue ? meta.venue + ', ' : ''}`;
  bibitem += `${meta.monthText} ${meta.year}, pp. ${meta.pages.replace('--', '–')}.\n`; 
  if (meta.cleanDoi) bibitem += `  \\doi{${meta.cleanDoi}}`;
  return bibitem;
}

function buildWordCitation(meta, refIndex) {
  const wordStyle = refIndex >= 10 ? "JACoW_Reference #10-99" : "JACoW_Reference";
  const cleanPages = meta.pages.replace('--', '–');

  let plain = `[${refIndex}] ${meta.cleanAuthors.join(', ')}, “${meta.plainTextTitle}”, in ${meta.shortBooktitle}, ${meta.venue ? meta.venue + ', ' : ''}${meta.monthText} ${meta.year}, pp. ${cleanPages}.\n`;
  if (meta.cleanDoi) plain += `  doi:${meta.cleanDoi}`;

  let html = `<p style="mso-style-name: '${wordStyle}'; font-family: 'Times New Roman', serif; font-size: 10pt; margin:0;">`;
  html += `[${refIndex}] ${meta.cleanAuthors.join(', ')}, “${meta.plainTextTitle}”, in <i style="font-style:italic;">${meta.shortBooktitle}</i>, ${meta.venue ? meta.venue + ', ' : ''}${meta.monthText} ${meta.year}, pp. ${cleanPages}. `;
  if (meta.cleanDoi) {
    html += `<a href="https://doi.org/${meta.cleanDoi}" style="mso-style-name: 'JACoW_Reference DOI'; color: #357EC7; text-decoration: underline;">doi:${meta.cleanDoi}</a>`;
  }
  html += `</p>`;

  return { plain, html };
}

/* ==========================================================================
   DOM EXTRACTION LAYER
   ========================================================================== */
function extractPageData() {
  const findCell = (label) => {
    const row = Array.from(document.querySelectorAll('tr')).find(r => r.textContent.includes(label));
    return row ? row.querySelectorAll('td')[1].textContent.trim() : '';
  };
  const getMeta = (n) => {
    const el = document.querySelector(`meta[name="${n}"], meta[property="${n}"]`);
    return el ? el.getAttribute('content') : '';
  };

  let rawAuthors = [];
  const authorCell = Array.from(document.querySelectorAll('td')).find(td => td.previousElementSibling && td.previousElementSibling.textContent.includes('Authors'));
  
  if (authorCell) {
    // Isolates names perfectly using explicit anchor tagging sequences
    const anchorElements = authorCell.querySelectorAll('a, i, em, span');
    if (anchorElements.length > 0) {
      rawAuthors = Array.from(anchorElements).map(el => el.textContent.trim()).filter(Boolean);
    } else {
      const stringBlock = authorCell.textContent.replace(/[\s\u00A0]+/g, ' ').trim();
      const namePart = stringBlock.split(/[A-Z]{3,}/)[0].trim(); 
      rawAuthors = namePart.split(/, and\s+|and\s+|,/g).map(a => a.trim()).filter(Boolean);
    }
  }

  if (rawAuthors.length === 0) {
    rawAuthors = Array.from(document.querySelectorAll('meta[name="citation_author"]')).map(n => n.getAttribute('content'));
  }

  // Standarization processor to clean spaces and handle middle initials gracefully
  const cleanAuthors = rawAuthors.map(author => {
    let normalized = author.replace(/[\s\u00A0]+/g, ' ').trim();
    if (normalized.includes(',')) {
      const parts = normalized.split(',');
      const familyName = parts[0].trim();
      const givenNames = parts[1].trim().split(' ').map(n => n.trim()).filter(Boolean).map(n => n.charAt(0) + '.').join(' ');
      normalized = `${givenNames} ${familyName}`;
    } else {
      normalized = normalized.replace(/\.([^\s])/g, '. $1');
    }
    return normalized.replace(/\s+/g, ' ').trim();
  });

  let paperId = findCell('Paper').replace(/download\s+/i, '').split('.')[0].split(' ')[0].trim();
  let doi = getMeta('citation_doi') || (document.querySelector('a[href*="doi.org"]') ? document.querySelector('a[href*="doi.org"]').href : '');
  let cleanDoi = doi.includes('doi.org/') ? doi.split('doi.org/').pop() : doi;

  let shortBooktitle = "CONFERENCE", venueCode = "VENUE";
  if (cleanDoi) {
    const parts = cleanDoi.split('-');
    if (parts.length > 1) {
      venueCode = parts[1];
      shortBooktitle = `Proc. ${venueCode.replace(/[0-9]/g, '')}'${venueCode.slice(-2)}`;
    }
  }

  let monthNum = "8", monthTxt = "Aug.";
  const dateStr = findCell('Date');
  if (dateStr && dateStr.includes('-')) {
    const tok = dateStr.split('-')[1].split(' ')[0].replace(/[^a-zA-Z]/g, '').substring(0, 3).toLowerCase();
    const map = { jan:["1","Jan."], feb:["2","Feb."], mar:["3","Mar."], apr:["4","Apr."], may:["5","May"], jun:["6","Jun."], jul:["7","Jul."], aug:["8","Aug."], sep:["9","Sep."], oct:["10","Oct."], nov:["11","Nov."], dec:["12","Dec."] };
    if (map[tok]) { monthNum = map[tok][0]; monthTxt = map[tok][1]; }
  }

  let lastName = "Author";
  if (cleanAuthors[0]) {
    lastName = cleanAuthors[0].split(' ').pop().trim();
  }

  return {
    rawTitle: findCell('Title') || document.title,
    cleanAuthors,
    venue: findCell('Conference') && findCell('Conference').includes(',') ? findCell('Conference').split(',').slice(1).join(',').trim() : findCell('Conference'),
    venueCode, shortBooktitle, paperId, pages: findCell('Pages').replace('–', '--'),
    exportBibUrl: Array.from(document.querySelectorAll('a')).find(a => a.textContent.includes('BibTeX') || (a.href && a.href.includes('-bib.')))?.href || '',
    monthNumeric: monthNum, monthText: monthTxt,
    year: findCell('Published') ? findCell('Published').split(' ').pop() : '2018',
    cleanDoi, citeKey: `${lastName}:${venueCode}-${paperId}`
  };
}