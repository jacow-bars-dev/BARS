document.getElementById('scrapeBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  // 1. Load the external JSON journal dictionary asynchronously
  let journalMap = {};
  try {
    const configUrl = chrome.runtime.getURL('journals.json');
    const response = await fetch(configUrl);
    journalMap = await response.json();
  } catch (error) {
    console.warn("Could not load journals.json mapping file, using raw data instead.", error);
  }

  // 2. Inject the parser function into the active journal tab
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractJournalMetadata
  }, (results) => {
    if (!results || !results[0]) {
      document.getElementById('output').value = "Failed to extract metadata.";
      return;
    }

    const meta = results[0].result;

    // 3. Clean up the scraped journal name and check the external data map
    const rawJournal = meta.journal ? meta.journal.trim() : "";
    const abbreviatedJournal = journalMap[rawJournal] || rawJournal || "Phys. Rev. Accel. Beams";

    // 4. Construct a clean, predictable citation key
    const firstAuthorLower = meta.authors[0] ? meta.authors[0].split(' ').pop().toLowerCase() : 'author';
    const shortJournalKey = abbreviatedJournal.replace(/[^a-zA-Z]/g, '').toLowerCase().substring(0, 5);
    const citeKey = `${firstAuthorLower}:${shortJournalKey}${meta.year || ''}`;

    // 5. Format the advanced BibTeX entry
    const bibtex = `@article{${citeKey},
  author  = "${meta.authors.join(' and ')}",
  title   = "{${meta.title}}",
  journal = "${abbreviatedJournal}",
  volume  = "${meta.volume || ''}",
  pages   = "${meta.pages || ''}",
  year    = "${meta.year || ''}",
  doi     = "${meta.doi || ''}",
  url     = "${tab.url}"
}`;

    document.getElementById('output').value = bibtex;
  });
});

// The content script scraper function remains completely clean and independent
function extractJournalMetadata() {
  const getMeta = (name) => {
    const el = document.querySelector(`meta[name="${name}"], meta[property="${name}"]`);
    return el ? el.getAttribute('content') : '';
  };

  const authorNodes = document.querySelectorAll('meta[name="citation_author"]');
  const authors = Array.from(authorNodes).map(node => node.getAttribute('content'));

  return {
    title: getMeta('citation_title') || document.title,
    authors: authors.length > 0 ? authors : ['Unknown Author'],
    journal: getMeta('citation_journal_title'),
    volume: getMeta('citation_volume'),
    issue: getMeta('citation_issue'),
    pages: getMeta('citation_firstpage') ? `${getMeta('citation_firstpage')}–${getMeta('citation_lastpage')}` : '',
    year: getMeta('citation_publication_date') ? getMeta('citation_publication_date').split('/')[0] : '',
    doi: getMeta('citation_doi')
  };
}