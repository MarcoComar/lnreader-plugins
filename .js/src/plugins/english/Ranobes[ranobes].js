"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RanobesPlugin = void 0;
const htmlparser2_1 = require("htmlparser2");
const cheerio_1 = require("cheerio");
const fetch_1 = require("@libs/fetch");
const novelStatus_1 = require("@libs/novelStatus");
const SITE_PAGE_SIZE = 25;
class RanobesPlugin {
    constructor(metadata) {
        this.parseDate = (date) => {
            const now = new Date();
            if (!date)
                return now.toISOString();
            if (this.id === 'ranobes-ru') {
                if (date.includes(' в '))
                    return date.replace(' в ', ' г., ');
                const [when, time] = date.split(', ');
                if (!time)
                    return now.toISOString();
                const [h, m] = time.split(':');
                switch (when) {
                    case 'Сегодня':
                        now.setHours(parseInt(h, 10));
                        now.setMinutes(parseInt(m, 10));
                        break;
                    case 'Вчера':
                        now.setDate(now.getDate() - 1);
                        now.setHours(parseInt(h, 10));
                        now.setMinutes(parseInt(m, 10));
                        break;
                    default:
                        return now.toISOString();
                }
            }
            else {
                const [num, xz, ago] = date.split(' ');
                if (ago !== 'ago')
                    return now.toISOString();
                switch (xz) {
                    case 'minutes':
                        now.setMinutes(parseInt(num, 10));
                        break;
                    case 'hour':
                    case 'hours':
                        now.setHours(parseInt(num, 10));
                        break;
                    case 'day':
                    case 'days':
                        now.setDate(now.getDate() - parseInt(num, 10));
                        break;
                    case 'month':
                    case 'months':
                        now.setMonth(now.getMonth() - parseInt(num, 10));
                        break;
                    case 'year':
                    case 'years':
                        now.setFullYear(now.getFullYear() - parseInt(num, 10));
                        break;
                    default:
                        return now.toISOString();
                }
            }
            return now.toISOString();
        };
        this.tocCache = {};
        this.id = metadata.id;
        this.name = metadata.sourceName;
        this.icon = 'multisrc/ranobes/ranobes/icon.png';
        this.site = metadata.sourceSite;
        this.version = '2.0.4';
        this.options = metadata.options;
    }
    async safeFecth(url, init, emptyOn404) {
        const r = await (0, fetch_1.fetchApi)(url, init);
        if (r.status === 404 && emptyOn404)
            return '';
        if (!r.ok)
            throw new Error('Could not reach site (' + r.status + ') try to open in webview.');
        const data = await r.text();
        const title = data.match(/<title>(.*?)<\/title>/)?.[1]?.trim();
        if (title &&
            (title == 'Bot Verification' ||
                title == 'You are being redirected...' ||
                title == 'Un instant...' ||
                title == 'One moment...' ||
                title == 'Just a moment...' ||
                title == 'Redirecting...'))
            throw new Error('Captcha error, please open in webview');
        return data;
    }
    parseNovels(html) {
        const novels = [];
        let tempNovel = {};
        tempNovel.name = '';
        const baseUrl = this.site;
        let isParsingNovel = false;
        let isTitleTag = false;
        let isNovelName = false;
        const parser = new htmlparser2_1.Parser({
            onopentag(name, attribs) {
                if (attribs['class']?.includes('short-cont')) {
                    isParsingNovel = true;
                }
                if (isParsingNovel) {
                    if (name === 'h2' && attribs['class']?.includes('title')) {
                        isTitleTag = true;
                    }
                    if (isTitleTag && name === 'a') {
                        tempNovel.path = attribs['href'].slice(baseUrl.length);
                        isNovelName = true;
                    }
                    if (name === 'figure') {
                        tempNovel.cover = attribs['style'].replace(/.*url\((.*?)\)./g, '$1');
                    }
                    if (tempNovel.path && tempNovel.cover) {
                        novels.push(tempNovel);
                        tempNovel = {};
                        tempNovel.name = '';
                    }
                }
            },
            ontext(data) {
                if (isNovelName) {
                    tempNovel.name += data;
                }
            },
            onclosetag(name) {
                if (name === 'h2') {
                    isNovelName = false;
                    isTitleTag = false;
                }
                if (name === 'figure') {
                    isParsingNovel = false;
                }
            },
        });
        parser.write(html);
        parser.end();
        return novels;
    }
    parseChapters(data) {
        const chapter = [];
        data.chapters.map((item) => {
            chapter.push({
                name: item.title,
                releaseTime: new Date(item.date).toISOString(),
                path: item.link.slice(this.site.length),
            });
        });
        return chapter.reverse();
    }
    async popularNovels(page) {
        const link = `${this.site}/${this.options.path}/page/${page}/`;
        const body = await this.safeFecth(link);
        return this.parseNovels(body);
    }
    async parseNovel(novelPath) {
        const baseUrl = this.site;
        const html = await this.safeFecth(baseUrl + novelPath);
        const novel = {
            path: novelPath,
            name: '',
            summary: '',
            chapters: [],
            totalPages: 1,
        };
        let isCover = false;
        let isAuthor = false;
        let isSummary = false;
        let isDescription = false;
        let isStyle = false;
        let isStatus = false;
        let isStatusText = false;
        let isGenres = false;
        let isGenresText = false;
        let isMaxChapters = false;
        let isChapter = false;
        let isChapterTitle = false;
        let isChapterDate = false;
        const genreArray = [];
        const chapters = [];
        let tempchapter = {};
        let maxChapters = 0;
        const fixDate = this.parseDate;
        const parser = new htmlparser2_1.Parser({
            onopentag(name, attribs) {
                if (attribs['class'] === 'poster') {
                    isCover = true;
                }
                if (isCover && name === 'img') {
                    novel.name = attribs['alt'];
                    novel.cover = baseUrl + attribs['src'];
                }
                if ((name === 'div' &&
                    attribs['class'] === 'moreless cont-text showcont-h') ||
                    (attribs['class'] === 'cont-text showcont-h' &&
                        attribs['itemprop'] === 'description')) {
                    isSummary = true;
                }
                // newer markup: the first cont-text block inside .r-desription
                if (name === 'div' && attribs['class']?.includes('r-desription')) {
                    isDescription = true;
                }
                if (isDescription &&
                    name === 'div' &&
                    attribs['class']?.startsWith('cont-text')) {
                    isSummary = true;
                    isDescription = false;
                }
                if (name === 'style') {
                    isStyle = true;
                }
                if (name === 'li' &&
                    attribs['title'] &&
                    (attribs['title'].includes('Original status') ||
                        attribs['title'].includes('Статус оригинала'))) {
                    isStatus = true;
                }
                if (name === 'a' && attribs['rel'] === 'chapter') {
                    isChapter = true;
                    tempchapter.path = attribs['href'].replace(baseUrl, '');
                }
                if (isChapter &&
                    name === 'span' &&
                    attribs['class'] === 'title ellipses') {
                    isChapterTitle = true;
                }
                if (isChapter && name === 'span' && attribs['class'] === 'grey') {
                    isChapterDate = true;
                }
                if (name === 'li' &&
                    (attribs['title'] ==
                        'Glossary + illustrations + division of chapters, etc.' ||
                        attribs['title'] ===
                            'Глоссарий + иллюстраций + разделение глав и т.д.')) {
                    isMaxChapters = true;
                }
            },
            onopentagname(name) {
                if (isSummary && name === 'br') {
                    novel.summary += '\n';
                }
                if (isStatus && name === 'a') {
                    isStatusText = true;
                }
                if (isGenres && name === 'a') {
                    isGenresText = true;
                }
            },
            onattribute(name, value) {
                if (name === 'itemprop' && value === 'creator') {
                    isAuthor = true;
                }
                if (name === 'id' && value === 'mc-fs-genre') {
                    isGenres = true;
                }
            },
            ontext(data) {
                if (isAuthor) {
                    novel.author = data;
                }
                if (isSummary && !isStyle) {
                    novel.summary += data;
                }
                if (isStatusText) {
                    novel.status =
                        data === 'Ongoing' || data == 'В процессе'
                            ? novelStatus_1.NovelStatus.Ongoing
                            : novelStatus_1.NovelStatus.Completed;
                }
                if (isGenresText) {
                    genreArray.push(data);
                }
                if (isMaxChapters) {
                    const isNumber = data.replace(/\D/g, '');
                    if (isNumber) {
                        maxChapters = parseInt(isNumber, 10);
                    }
                }
                if (isChapter) {
                    if (isChapterTitle)
                        tempchapter.name = data.trim();
                    if (isChapterDate)
                        tempchapter.releaseTime = fixDate(data.trim());
                }
            },
            onclosetag(name) {
                if (name === 'a') {
                    isCover = false;
                    isAuthor = false;
                    isStatusText = false;
                    isGenresText = false;
                    isStatus = false;
                }
                if (name === 'style') {
                    isStyle = false;
                }
                if (name === 'p' && isSummary) {
                    novel.summary += '\n\n';
                }
                if (name === 'div') {
                    isSummary = false;
                    isGenres = false;
                }
                if (name === 'li') {
                    isMaxChapters = false;
                }
                if (name === 'a') {
                    isChapter = false;
                    if (tempchapter.name) {
                        chapters.push({ ...tempchapter, page: '1' });
                        tempchapter = {};
                    }
                }
                if (name === 'span') {
                    if (isChapterTitle)
                        isChapterTitle = false;
                    if (isChapterDate)
                        isChapterDate = false;
                }
            },
        });
        parser.write(html);
        parser.end();
        novel.summary = novel.summary
            ?.replace(/[ \t]*\n[ \t]*/g, '\n')
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
        novel.genres = genreArray.join(', ');
        novel.totalPages = Math.ceil((maxChapters || 1) / 25);
        // The novel page only lists the latest chapters, so the list comes from
        // the table of contents. Errors are not swallowed: the latest chapters
        // would end up on page 1 in the wrong order.
        const toc = await this.getToc(novelPath, html);
        novel.totalPages = Math.max(Math.ceil(toc.total / toc.pageSize), 1);
        novel.latestChapter = toc.newest[0];
        novel.chapters = (await this.getAppPage(toc, 1)).map(chapter => ({
            ...chapter,
            page: '1',
        }));
        if (!novel.chapters.length && chapters.length) {
            novel.chapters = chapters.reverse();
        }
        return novel;
    }
    async parsePage(novelPath, page) {
        const cached = this.tocCache[novelPath];
        const toc = cached
            ? await this.refreshToc(cached)
            : await this.getToc(novelPath);
        return { chapters: await this.getAppPage(toc, parseInt(page, 10) || 1) };
    }
    // The site's table of contents is newest first, so every new chapter
    // shifts all its pages. Chapters are placed by their index counted from
    // the first chapter, which does not change when new ones are published:
    // app page k shows indexes [size * (k - 1), size * k).
    async getAppPage(toc, page) {
        const size = toc.pageSize;
        const from = size * (page - 1);
        const to = Math.min(toc.total, size * page) - 1;
        if (from > to)
            return [];
        // The newest website page may be partially filled.
        // Subsequent website pages contain SITE_PAGE_SIZE chapters.
        const newestCount = toc.newest.length;
        if (!newestCount) {
            throw new Error('No chapters on newest directory page');
        }
        const sitePageForPosition = (position) => position < newestCount
            ? 1
            : 2 + Math.floor((position - newestCount) / size);
        const firstSitePage = sitePageForPosition(toc.total - 1 - to);
        const lastSitePage = sitePageForPosition(toc.total - 1 - from);
        const result = [];
        for (let sitePage = firstSitePage; sitePage <= lastSitePage; sitePage++) {
            // toc.newest is fresh: getToc/refreshToc read it right before this call
            const list = sitePage === 1
                ? toc.newest
                : (await this.fetchChapterList(toc.chaptersPath, sitePage)).chapters;
            list.forEach((chapter, position) => {
                const siteOffset = sitePage === 1 ? 0 : newestCount + size * (sitePage - 2);
                const index = toc.total - 1 - (siteOffset + position);
                if (index >= from && index <= to)
                    result[index - from] = chapter;
            });
        }
        if (result.length !== to - from + 1 ||
            Array.from({ length: to - from + 1 }, (_, index) => result[index]).some(chapter => !chapter)) {
            throw new Error('Incomplete Ranobes chapter page');
        }
        return result;
    }
    // re-reads the newest page and counts the chapters published since
    async refreshToc(toc) {
        const newest = (await this.fetchChapterList(toc.chaptersPath, 1)).chapters;
        const added = newest.findIndex(chapter => chapter.path === toc.newest[0]?.path);
        if (added < 0)
            return this.buildToc(toc.novelPath, toc.chaptersPath);
        toc.total += added;
        toc.newest = newest;
        return toc;
    }
    async getToc(novelPath, novelHtml) {
        // the table of contents slug may differ from the novel slug, take the
        // link from the novel page
        const html = novelHtml ?? (await this.safeFecth(this.site + novelPath));
        const pagePath = this.id == 'ranobes'
            ? novelPath.split('-')[0]
            : '/' + novelPath.split('-').slice(1).join('-').split('.')[0];
        const chaptersPath = html.match(/\/chapters\/[^"'/?#]+\/(?=["'])/)?.[0].slice(0, -1) ||
            '/chapters' + pagePath.replace(this.options.path + '/', '');
        return this.buildToc(novelPath, chaptersPath);
    }
    async buildToc(novelPath, chaptersPath) {
        const first = await this.fetchChapterList(chaptersPath, 1);
        const pageSize = SITE_PAGE_SIZE;
        let total = first.totalCount;
        if (total === undefined) {
            const lastPageCount = first.pagesCount > 1
                ? (await this.fetchChapterList(chaptersPath, first.pagesCount))
                    .chapters.length
                : first.chapters.length;
            total =
                first.pagesCount > 1
                    ? first.chapters.length +
                        Math.max(0, first.pagesCount - 2) * SITE_PAGE_SIZE +
                        lastPageCount
                    : first.chapters.length;
        }
        const toc = {
            novelPath,
            chaptersPath,
            pageSize,
            total,
            newest: first.chapters,
        };
        this.tocCache[novelPath] = toc;
        return toc;
    }
    // chapters of one site page, newest first
    async fetchChapterList(chaptersPath, sitePage) {
        const pageBody = await this.safeFecth(this.site + chaptersPath + '/page/' + sitePage);
        const baseUrl = this.site;
        let isScript = false;
        let isChapter = false;
        let isChapterInfo = false;
        let isChapterDate = false;
        let chapters = [];
        let tempchapter = {};
        const fixDate = this.parseDate;
        let dataJson = { chapters: [] };
        // Modern Ranobes pages store chapter data in an embedded JSON element.
        const embeddedJson = (0, cheerio_1.load)(pageBody)('#chapters-data').text().trim();
        if (embeddedJson) {
            dataJson = JSON.parse(embeddedJson);
        }
        const parser = new htmlparser2_1.Parser({
            onopentag(name, attribs) {
                if (name === 'div' && attribs['class'] === 'cat_block cat_line') {
                    isChapter = true;
                }
                if (isChapter && name === 'a' && attribs['title'] && attribs['href']) {
                    tempchapter.name = attribs['title'];
                    tempchapter.path = attribs['href'].replace(baseUrl, '');
                }
                if (name === 'span' && attribs['class'] === 'grey small') {
                    isChapterInfo = true;
                }
                if (name === 'small' && isChapterInfo) {
                    isChapterDate = true;
                }
            },
            ontext(data) {
                if (isChapterDate)
                    tempchapter.releaseTime = fixDate(data.trim());
                if (isScript && !embeddedJson) {
                    if (data.includes('window.__DATA__ =')) {
                        dataJson = JSON.parse(data.replace('window.__DATA__ =', ''));
                    }
                }
            },
            onclosetag(name) {
                if (name === 'a' && tempchapter.name) {
                    chapters.push(tempchapter);
                    tempchapter = {};
                }
                if (name === 'div') {
                    isChapter = false;
                }
                if (name === 'span') {
                    isChapterInfo = false;
                }
                if (name === 'small') {
                    isChapterDate = false;
                }
                if (name === 'main') {
                    isScript = true;
                }
                if (name === 'script') {
                    isScript = false;
                }
            },
        });
        parser.write(pageBody);
        parser.end();
        if (dataJson.chapters?.length) {
            // parseChapters returns oldest first
            chapters = this.parseChapters(dataJson).reverse();
        }
        const pageLinks = pageBody
            .split(chaptersPath + '/page/')
            .slice(1)
            .map(rest => parseInt(rest, 10) || 1);
        const pagesCount = Math.max(Number(dataJson.pages_count) || 1, sitePage, ...pageLinks);
        const reportedTotal = Number(dataJson.count_all);
        const totalCount = Number.isSafeInteger(reportedTotal) && reportedTotal > 0
            ? reportedTotal
            : undefined;
        return { chapters, pagesCount, totalCount };
    }
    async parseChapter(chapterPath) {
        const html = await this.safeFecth(this.site + chapterPath);
        const $ = (0, cheerio_1.load)(html);
        const content = $('#arrticle');
        content.find('script, style, ins, [id^="bg-ssp"]').remove();
        return content.html()?.trim() || '';
    }
    async searchNovels(searchTerm, page) {
        let html;
        if (this.id === 'ranobes-ru') {
            html = await this.safeFecth(this.site + '/index.php?do=search', {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Referer: this.site + '/',
                },
                method: 'POST',
                body: new URLSearchParams({
                    do: 'search',
                    subaction: 'search',
                    search_start: page.toString(),
                    story: searchTerm,
                }).toString(),
            });
        }
        else {
            const link = `${this.site}/search/${searchTerm}/page/${page}`;
            // the English site answers 404 when nothing is found
            html = await this.safeFecth(link, undefined, true);
        }
        return this.parseNovels(html);
    }
}
exports.RanobesPlugin = RanobesPlugin;
const plugin = new RanobesPlugin({ "id": "ranobes", "sourceSite": "https://ranobes.net", "sourceName": "Ranobes", "options": { "lang": "English", "path": "novels" } });
exports.default = plugin;
