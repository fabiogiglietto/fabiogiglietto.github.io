/**
 * Centralized Configuration
 *
 * All hardcoded IDs, usernames, and constants used across collectors and generators.
 * This file serves as the single source of truth for personal identifiers.
 */

// Load environment variables
require('dotenv').config();

const config = {
  // Personal Identifiers
  name: 'Fabio Giglietto',
  title: 'Full Professor of Internet Studies',
  institution: 'University of Urbino Carlo Bo',
  department: 'Department of Communication Sciences, Humanities and International Studies',
  email: 'fabio.giglietto@uniurb.it',
  phone: '+39 0722 305726',
  office: 'Room 3.12, Via Saffi 15',
  officeHours: 'Monday and Wednesday, 11:00-13:00 or by appointment',

  // University Profile
  universityProfileUrl: 'https://www.uniurb.it/persone/fabio-giglietto',

  // Research
  // Headlines kept out of the published web mentions, for pages that name him
  // without being about him. Punctuation, capitals and the outlet are ignored.
  hiddenMentions: [
    // Centro Studi Sereno Regis, 2026-01-29: only credits him for a photo.
    'La schedatura dei docenti, l’antifascismo e il tarlo della scuola del ’68'
  ],
  // Bing News search (scripts/collectors/websearch.js). Off until the owner
  // accepts its terms: the feed is licensed for display in an RSS aggregator for
  // personal, non-commercial use, and using it counts as acceptance.
  bingNewsEnabled: false,
  // Extra Bing News searches, for articles whose headline or summary leaves the
  // name out. Each result counts only once the full name is read on its page.
  newsQueries: [
    'Giglietto Urbino',
    'Giglietto disinformazione',
    'Giglietto Meta algoritmo',
    'Università di Urbino studio Meta algoritmo',
    'Università di Urbino studio disinformazione social',
    '"Mapping Italian News"'
  ],
  researchInterests: [
    'Social Media Analysis',
    'Computational Social Science',
    'Digital Methods',
    'Information Disorder'
  ],
  expertise: [
    'disinformation research',
    'social media analysis',
    'computational social science',
    'internet studies',
    'coordinated online behavior',
    'misinformation detection'
  ],

  // Academic Profile IDs
  orcidId: process.env.ORCID_ID || '0000-0001-8019-1035',
  scholarId: process.env.SCHOLAR_ID || 'FmenbcUAAAAJ',

  // Social Media Handles
  social: {
    github: {
      username: 'fabiogiglietto',
      url: 'https://github.com/fabiogiglietto'
    },
    bluesky: {
      handle: 'fabiogiglietto.bsky.social',
      url: 'https://bsky.app/profile/fabiogiglietto.bsky.social'
    },
    mastodon: {
      username: 'fabiogiglietto',
      instance: 'aoir.social',
      url: 'https://aoir.social/@fabiogiglietto'
    },
    linkedin: {
      username: 'fabiogiglietto',
      url: 'https://www.linkedin.com/in/fabiogiglietto'
    },
    threads: {
      username: 'fabiogiglietto',
      url: 'https://www.threads.net/@fabiogiglietto'
    }
  },

  // Institutional Repository (ORA UNIURB / IRIS)
  ora: {
    baseUrl: 'https://ora.uniurb.it',
    oaiEndpoint: 'https://ora.uniurb.it/oai/request',
    searchUrl: 'https://ora.uniurb.it/simple-search',
    researcherProfileId: 'rp03290',
    profileUrl: 'https://ora.uniurb.it/cris/rp/rp03290'
  },

  // External Resource URLs
  urls: {
    toreadFeed: 'https://raw.githubusercontent.com/fabiogiglietto/toread/main/output/feed.json',
    toreadRepo: 'https://github.com/fabiogiglietto/toread',
    rForCommResearch: 'https://github.com/fabiogiglietto/R-for-communication-research',
    socialMediaPython: 'https://github.com/fabiogiglietto/social-media-python'
  },

  // URL builders
  buildScholarUrl: function (publicationId) {
    return `https://scholar.google.com/citations?user=${this.scholarId}&citation_for_view=${this.scholarId}:${publicationId}`;
  },

  buildScholarProfileUrl: function () {
    return `https://scholar.google.com/citations?user=${this.scholarId}&view_op=list_works&sortby=pubdate`;
  },

  buildLinkedInPostUrl: function (activityId) {
    if (activityId) {
      return `https://linkedin.com/posts/${this.social.linkedin.username}_${activityId}`;
    }
    return this.social.linkedin.url;
  },

  buildBlueskyPostUrl: function (postId) {
    return `https://bsky.app/profile/${this.social.bluesky.handle}/post/${postId}`;
  },

  buildMastodonPostUrl: function (postId) {
    return `https://${this.social.mastodon.instance}/@${this.social.mastodon.username}/${postId}`;
  }
};

module.exports = config;
