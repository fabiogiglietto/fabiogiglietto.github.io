/**
 * Toread Papers Collector
 * Fetches papers from the GitHub toread repository feed.json
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

class ToreadCollector {
  constructor() {
    this.baseDir = path.join(__dirname, '..', '..', 'public', 'data');
    this.feedUrl = 'https://raw.githubusercontent.com/fabiogiglietto/toread/main/output/feed.json';
  }

  async fetchFromUrl(url) {
    return new Promise((resolve, reject) => {
      https.get(url, (res) => {
        let data = '';
        
        res.on('data', (chunk) => {
          data += chunk;
        });
        
        res.on('end', () => {
          try {
            const jsonData = JSON.parse(data);
            resolve(jsonData);
          } catch (parseError) {
            reject(new Error(`Error parsing JSON: ${parseError.message}`));
          }
        });
      }).on('error', (err) => {
        reject(new Error(`HTTPS request failed: ${err.message}`));
      });
    });
  }

  extractYear(dateString) {
    if (!dateString) return null;
    const date = new Date(dateString);
    return isNaN(date.getFullYear()) ? null : date.getFullYear();
  }

  /**
   * The day the paper entered the reading list, or null when the feed does not
   * say. `date_published` is no substitute: it is the journal's date, often a
   * future issue or 1 January of a bare year.
   */
  extractDateAdded(item) {
    const added = item._discovery_date;
    return added && !isNaN(Date.parse(added)) ? added : null;
  }

  /**
   * Sort in place, most recently added first, undated papers last. Ties keep
   * the feed's own order. The page prints papers in this order.
   */
  sortByDateAdded(papers) {
    const time = (paper) => (paper.dateAdded ? Date.parse(paper.dateAdded) : 0);
    return papers.sort((a, b) => time(b) - time(a));
  }

  extractDoi(url) {
    if (!url) return null;
    // Extract DOI from URL like https://doi.org/10.1234/example
    const doiMatch = url.match(/doi\.org\/(.+)$/);
    return doiMatch ? doiMatch[1] : null;
  }

  extractVenue(academic) {
    if (!academic) return null;
    
    // Try to extract venue from various academic metadata fields
    if (academic.journal) return academic.journal;
    if (academic.venue) return academic.venue;
    if (academic.publisher) return academic.publisher;
    if (academic.container_title) return academic.container_title;
    
    return null;
  }

  /**
   * Cheap structural check against the published feed contract
   * (toread/schema/feed.schema.json is normative; this mirrors its
   * load-bearing parts without pulling in a schema validator).
   * Returns an array of problem descriptions; empty means OK.
   */
  validateFeedShape(feedData) {
    const errors = [];
    if (!feedData || typeof feedData !== 'object') {
      errors.push('feed is not an object');
      return errors;
    }
    if (feedData.version !== 'https://jsonfeed.org/version/1.1') {
      errors.push(`unexpected feed version: ${feedData.version}`);
    }
    if (!Array.isArray(feedData.items)) {
      errors.push('items is not an array');
      return errors;
    }
    const badItems = feedData.items.filter(
      (it) =>
        !it ||
        typeof it.id !== 'string' ||
        !it.id.startsWith('bibtex:') ||
        typeof it.title !== 'string'
    );
    if (badItems.length > 0) {
      errors.push(
        `${badItems.length} item(s) missing a string "bibtex:*" id or title`
      );
    }
    return errors;
  }

  async collect() {
    try {
      console.log('Fetching toread papers from GitHub feed...');

      // Fetch the JSON feed from GitHub
      const feedData = await this.fetchFromUrl(this.feedUrl);

      // Contract gate: on drift, return null so the previously collected
      // toread.json is kept (last-good) instead of publishing garbage.
      const contractErrors = this.validateFeedShape(feedData);
      if (contractErrors.length > 0) {
        console.error(
          `toread feed violates the published contract: ${contractErrors.join('; ')}`
        );
        return null;
      }

      console.log(`Found ${feedData.items.length} papers in the feed`);

      // Convert feed items to our paper format
      const papers = feedData.items.map(item => {
        const academic = item._academic || {};
        const year = this.extractYear(item.date_published) || this.extractYear(academic.published_date);
        const doi = this.extractDoi(item.url) || academic.doi;
        const venue = this.extractVenue(academic);
        
        return {
          id: item.id,
          title: item.title,
          authors: item.authors ? item.authors.map(author => author.name || author) : [],
          venue: venue,
          year: year,
          url: item.url || item.external_url,
          doi: doi,
          abstract: item.content_text,
          tags: item.tags || [],
          dateAdded: this.extractDateAdded(item),
          status: "to-read", // Default status for all papers
          citationCount: academic.citation_count || 0,
          referenceCount: academic.reference_count || 0,
          publisher: academic.publisher,
          type: academic.type,
          confidenceScore: academic.confidence_score
        };
      });

      this.sortByDateAdded(papers);

      // Calculate metadata
      const metadata = {
        totalPapers: papers.length,
        toRead: papers.filter(p => p.status === 'to-read').length,
        inProgress: papers.filter(p => p.status === 'in-progress').length,
        completed: papers.filter(p => p.status === 'completed').length,
        feedInfo: {
          title: feedData.title,
          description: feedData.description,
          lastBuildDate: feedData.lastBuildDate
        }
      };

      const toreadData = {
        papers: papers,
        metadata: metadata,
        lastUpdated: new Date().toISOString(),
        source: 'https://github.com/fabiogiglietto/toread'
      };

      console.log(`Successfully processed ${papers.length} papers from toread feed`);
      return toreadData;
      
    } catch (error) {
      console.error('Error collecting toread data:', error.message);
      
      // Return fallback data in case of error
      return {
        papers: [],
        metadata: {
          totalPapers: 0,
          toRead: 0,
          inProgress: 0,
          completed: 0,
          error: error.message
        },
        lastUpdated: new Date().toISOString(),
        source: 'https://github.com/fabiogiglietto/toread'
      };
    }
  }
}

const collector = new ToreadCollector();

module.exports = {
  collect: () => collector.collect(),
  name: 'toread'
};