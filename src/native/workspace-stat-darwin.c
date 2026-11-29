// Compute a workspace observation using Darwin libc. Never open a file payload.
// A successful output contains only a digest and aggregate counts.
#include <CommonCrypto/CommonDigest.h>
#include <errno.h>
#include <fts.h>
#include <inttypes.h>
#include <stdint.h>
#include <limits.h>
#include <stdlib.h>
#include <locale.h>
#include <wchar.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>

static int order(const FTSENT **a, const FTSENT **b) {
    return strcmp((*a)->fts_name, (*b)->fts_name);
}

static void fields(const struct stat *s, uint64_t out[9]) {
    out[0] = s->st_dev; out[1] = s->st_ino; out[2] = s->st_mode;
    out[3] = s->st_size; out[4] = s->st_nlink;
    out[5] = s->st_mtimespec.tv_sec; out[6] = s->st_mtimespec.tv_nsec;
    out[7] = s->st_ctimespec.tv_sec; out[8] = s->st_ctimespec.tv_nsec;
}

int main(int argc, char **argv) {
    if (argc < 2 || !setlocale(LC_CTYPE, "en_US.UTF-8")) return 1;
    uint64_t cutoff = UINT64_MAX, recent_bytes = 0;
    char recent[32][PATH_MAX];
    size_t count = 0;
    int collect = argc >= 3 && argv[2][0];
    if (collect) {
        char *end;
        errno = 0;
        cutoff = strtoull(argv[2], &end, 10);
        if (errno || !argv[2][0] || *end) return 1;
    }
    char *paths[] = {argv[1], NULL};
    FTS *tree = fts_open(paths, FTS_PHYSICAL | FTS_NOCHDIR, order);
    if (!tree) return 2;
    CC_SHA256_CTX ctx;
    CC_SHA256_Init(&ctx);
    FTSENT *e;
    uint64_t files = 0, dirs = 0, logical = 0, newest_ms = 0;
    while (1) {
        errno = 0;
        e = fts_read(tree);
        if (!e) { if (errno) return 3; break; }
        if (e->fts_info != FTS_F && e->fts_info != FTS_D && e->fts_info != FTS_DP) return 4;
        // Let the policy-aware snapshot handle this directory. Do not enumerate
        // thousands of files just to decide whether a cache receipt can be used.
        if (e->fts_info == FTS_D && e->fts_level > 0) {
            for (int arg = 3; arg < argc; arg++)
                if (!strcmp(e->fts_name, argv[arg])) return 4;
        }
        uint64_t meta[9];
        fields(e->fts_statp, meta);
        const char *name = e->fts_name;
        mbstate_t utf8 = {0};
        if (strstr(name, "\xef\xbf\xbd") || mbsrtowcs(NULL, &name, 0, &utf8) == (size_t)-1) return 4;
        int in_window = 0;
        for (size_t i = 5; i <= 7; i += 2) {
            if ((int64_t)meta[i] < 0) continue;
            if (meta[i] > UINT64_MAX / 1000 - 1) return 4;
            uint64_t ms = meta[i] * 1000 + (meta[i + 1] + 999999) / 1000000;
            if (meta[i] * 1000 + meta[i + 1] / 1000000 >= cutoff) in_window = 1;
            if (ms > newest_ms) newest_ms = ms;
        }
        if (collect && in_window && e->fts_info != FTS_DP) {
            if (count == 32 || e->fts_pathlen >= PATH_MAX ||
                (e->fts_info == FTS_F && meta[3] > 1024 * 1024 - recent_bytes)) collect = 0;
            else {
                memcpy(recent[count++], e->fts_path, e->fts_pathlen + 1);
                if (e->fts_info == FTS_F) recent_bytes += meta[3];
            }
        }
        if (e->fts_info == FTS_DP) {
            struct stat now;
            uint64_t end[9];
            if (lstat(e->fts_accpath, &now)) return 5;
            fields(&now, end);
            if (memcmp(meta, end, sizeof(end))) return 6;
        } else if (e->fts_info == FTS_D) dirs++;
        else {
            if (UINT64_MAX - logical < meta[3]) return 4;
            files++; logical += meta[3];
        }
        CC_SHA256_Update(&ctx, &e->fts_info, sizeof(e->fts_info));
        CC_SHA256_Update(&ctx, e->fts_name, e->fts_namelen + 1);
        CC_SHA256_Update(&ctx, meta, sizeof(meta));
    }
    if (fts_close(tree)) return 7;
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256_Final(digest, &ctx);
    for (size_t i = 0; i < sizeof(digest); i++) printf("%02x", digest[i]);
    printf(" %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n", files, dirs, logical, newest_ms);
    if (collect) {
        fputs("paths", stdout);
        putchar(0);
        for (size_t i = 0; i < count; i++) {
            fputs(recent[i], stdout);
            putchar(0);
        }
    }
    return ferror(stdout) ? 7 : 0;
}
