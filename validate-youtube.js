#!/usr/bin/env node
/**
 * Validate YouTube links in sweet-home.json and export clean version
 * Uses YouTube oEmbed API to check if videos exist (404 = broken)
 */

const fs = require('fs');
const https = require('https');

const INPUT_FILE = '/Users/bhargav/Documents/Websites/Others/Krishna/json/sweet-home.json';
const OUTPUT_FILE = '/Users/bhargav/Documents/Websites/Others/Krishna/json/sweet-home-clean.json';
const CACHE_FILE = '/Users/bhargav/Documents/Websites/Others/Krishna/json/youtube-validation-cache.json';

// Load cache if exists
let validationCache = {};
if (fs.existsSync(CACHE_FILE)) {
    try {
        validationCache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
        console.log(`Loaded cache with ${Object.keys(validationCache).length} entries`);
    } catch (e) {
        console.log('Cache file corrupted, starting fresh');
    }
}

// Save cache
function saveCache() {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(validationCache, null, 2));
}

// Extract video ID from YouTube URL
function extractVideoId(url) {
    // Shorts format: https://www.youtube.com/shorts/VIDEO_ID
    const shortsMatch = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (shortsMatch) return shortsMatch[1];

    // Watch format: https://www.youtube.com/watch?v=VIDEO_ID
    const watchMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (watchMatch) return watchMatch[1];

    // youtu.be format: https://youtu.be/VIDEO_ID
    const shortMatch = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (shortMatch) return shortMatch[1];

    // Embed format: https://www.youtube.com/embed/VIDEO_ID
    const embedMatch = url.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
    if (embedMatch) return embedMatch[1];

    return null;
}

// Validate a single video using YouTube oEmbed API
function validateVideo(videoId) {
    return new Promise((resolve) => {
        // Check cache first
        if (validationCache[videoId] !== undefined) {
            resolve({ videoId, valid: validationCache[videoId], cached: true });
            return;
        }

        const url = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;

        https.get(url, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                const valid = res.statusCode === 200;
                validationCache[videoId] = valid;
                resolve({ videoId, valid, cached: false, statusCode: res.statusCode });
            });
        }).on('error', (err) => {
            // Network error - treat as unknown, don't cache as invalid
            console.error(`Network error for ${videoId}:`, err.message);
            resolve({ videoId, valid: true, cached: false, error: err.message });
        });

        // Timeout after 10 seconds
        setTimeout(() => {
            resolve({ videoId, valid: true, cached: false, timeout: true });
        }, 10000);
    });
}

// Main validation function
async function validateAll() {
    // Load data
    const rawData = fs.readFileSync(INPUT_FILE, 'utf-8');
    const data = JSON.parse(rawData);

    // Find all YouTube entries
    const youtubeEntries = data.filter(d => d.platform === 'youtube');
    console.log(`Found ${youtubeEntries.length} YouTube entries to validate`);

    // Extract video IDs
    const videoIds = youtubeEntries.map(entry => ({
        entry,
        videoId: extractVideoId(entry.url)
    })).filter(item => item.videoId);

    console.log(`Extracted ${videoIds.length} valid video IDs`);

    // Validate in batches to avoid rate limiting
    const BATCH_SIZE = 10;
    const DELAY_MS = 500; // Delay between batches
    const results = [];

    for (let i = 0; i < videoIds.length; i += BATCH_SIZE) {
        const batch = videoIds.slice(i, i + BATCH_SIZE);
        console.log(`\nValidating batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(videoIds.length / BATCH_SIZE)} (${batch.length} videos)...`);

        const batchPromises = batch.map(({ entry, videoId }) => validateVideo(videoId).then(result => ({ entry, ...result })));
        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);

        // Save cache after each batch
        saveCache();

        // Progress summary
        const valid = batchResults.filter(r => r.valid).length;
        const invalid = batchResults.filter(r => !r.valid).length;
        console.log(`  Batch result: ${valid} valid, ${invalid} broken`);

        // Log broken videos
        batchResults.filter(r => !r.valid).forEach(r => {
            console.log(`  ❌ BROKEN: ${r.entry.id} - ${r.entry.url} (${r.entry.title})`);
        });

        // Delay between batches
        if (i + BATCH_SIZE < videoIds.length) {
            await new Promise(resolve => setTimeout(resolve, DELAY_MS));
        }
    }

    // Summary
    const totalValid = results.filter(r => r.valid).length;
    const totalBroken = results.filter(r => !r.valid).length;
    console.log(`\n=== VALIDATION COMPLETE ===`);
    console.log(`Total validated: ${results.length}`);
    console.log(`Valid: ${totalValid}`);
    console.log(`Broken: ${totalBroken}`);

    // Create clean data (remove broken entries)
    const brokenUrls = new Set(results.filter(r => !r.valid).map(r => r.entry.url));
    const cleanData = data.filter(entry => !brokenUrls.has(entry.url));

    console.log(`\nOriginal entries: ${data.length}`);
    console.log(`Clean entries: ${cleanData.length}`);
    console.log(`Removed: ${data.length - cleanData.length} broken YouTube entries`);

    // Write clean JSON
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(cleanData, null, 2));
    console.log(`\nClean JSON written to: ${OUTPUT_FILE}`);

    // Also create a report of broken entries
    const brokenEntries = results.filter(r => !r.valid).map(r => ({
        id: r.entry.id,
        title: r.entry.title,
        url: r.entry.url,
        videoId: r.videoId
    }));
    const reportFile = '/Users/bhargav/Documents/Websites/Others/Krishna/json/broken-youtube-report.json';
    fs.writeFileSync(reportFile, JSON.stringify(brokenEntries, null, 2));
    console.log(`Broken entries report written to: ${reportFile}`);

    return { cleanData, brokenEntries };
}

// Run validation
validateAll().catch(console.error);