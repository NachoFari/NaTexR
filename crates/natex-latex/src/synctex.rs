//! Pure Rust SyncTeX parser for bidirectional editor <-> PDF synchronization.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read};
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use regex::Regex;

const MAX_SYNCTEX_DECOMPRESSED_BYTES: u64 = 25 * 1024 * 1024;

fn synctex_node_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^[a-zA-Z\[\(\$](\d+),(\d+):(-?\d+),(-?\d+)").expect("valid synctex node regex")
    })
}

fn synctex_input_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^Input:(\d+):(.+)$").expect("valid synctex input regex"))
}

/// A single positioned node extracted from a `.synctex.gz` file.
#[derive(Debug, Clone, Copy)]
struct SyncTexNode {
    page: usize,
    line: usize,
    x_sp: i64,
    y_sp: i64,
}

/// Parsed SyncTeX index for a single source file (or primary tag).
#[derive(Debug, Default)]
struct SyncTexData {
    line_to_page: BTreeMap<usize, usize>,
    nodes: Vec<SyncTexNode>,
}

/// Resolves the `.synctex.gz` file path for `file` inside `proj_dir`,
/// checking subdirectory-relative `<dir>/<stem>.synctex.gz`, then `<stem>.synctex.gz`
/// at project root, and finally falling back to `main.synctex.gz`.
fn resolve_synctex_path(proj_dir: &Path, file: &str) -> Option<PathBuf> {
    let norm = file.trim().replace('\\', "/");
    let stripped = norm.trim_start_matches("./").trim_start_matches('/');

    // Check relative subdirectory path first (e.g. `chapters/intro.tex` -> `chapters/intro.synctex.gz`)
    if !stripped.is_empty() && !stripped.contains(':') && !stripped.contains('\0') {
        let mut safe_rel = PathBuf::new();
        let mut valid = true;
        for comp in Path::new(stripped).components() {
            match comp {
                Component::Normal(s) => safe_rel.push(s),
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    valid = false;
                    break;
                }
            }
        }
        if valid && !safe_rel.as_os_str().is_empty() {
            let rel_synctex = proj_dir.join(safe_rel.with_extension("synctex.gz"));
            if rel_synctex.is_file() {
                if let (Ok(canon_root), Ok(canon_cand)) =
                    (proj_dir.canonicalize(), rel_synctex.canonicalize())
                {
                    if canon_cand.starts_with(&canon_root) {
                        return Some(rel_synctex);
                    }
                } else {
                    return Some(rel_synctex);
                }
            }
        }
    }

    let stem = Path::new(stripped)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty() && !s.contains("..") && !s.contains(':'))
        .unwrap_or("main");

    let candidate = proj_dir.join(format!("{stem}.synctex.gz"));
    if candidate.is_file() {
        return Some(candidate);
    }

    let fallback = proj_dir.join("main.synctex.gz");
    if fallback.is_file() {
        return Some(fallback);
    }

    None
}

/// Normalizes a path string for suffix matching against SyncTeX `Input:` entries.
fn normalize_rel_path(path: &str) -> String {
    path.replace('\\', "/")
        .trim_start_matches("./")
        .to_lowercase()
}

/// Parses a `.synctex.gz` file and extracts nodes matching `target_file`.
///
/// If `Input:<tag>:<path>` headers exist and one matches `target_file`, only nodes
/// with that tag are collected; otherwise tag `1` (the root document) is used.
fn parse_synctex_file(synctex_path: &Path, target_file: &str) -> SyncTexData {
    let file = match File::open(synctex_path) {
        Ok(f) => f,
        Err(e) => {
            tracing::debug!("Unable to open SyncTeX file {:?}: {}", synctex_path, e);
            return SyncTexData::default();
        }
    };

    let decoder = GzDecoder::new(file).take(MAX_SYNCTEX_DECOMPRESSED_BYTES);
    let reader = BufReader::new(decoder);

    let node_re = synctex_node_regex();
    let input_re = synctex_input_regex();

    let norm_target = normalize_rel_path(target_file);
    let target_filename = Path::new(&norm_target)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();

    let mut matched_tag: Option<u32> = None;
    let mut current_page: Option<usize> = None;
    let mut raw_nodes: Vec<(u32, SyncTexNode)> = Vec::new();

    for line_res in reader.lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => continue,
        };

        if let Some(caps) = input_re.captures(&line) {
            if let Ok(tag) = caps[1].parse::<u32>() {
                let input_path = normalize_rel_path(&caps[2]);
                if !norm_target.is_empty()
                    && (input_path.ends_with(&format!("/{norm_target}"))
                        || input_path == norm_target
                        || (!target_filename.is_empty()
                            && input_path.ends_with(&format!("/{target_filename}"))))
                {
                    matched_tag = Some(tag);
                }
            }
            continue;
        }

        if let Some(rest) = line.strip_prefix('{') {
            if !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()) {
                if let Ok(p) = rest.parse::<usize>() {
                    current_page = Some(p);
                }
            }
            continue;
        }

        if line.starts_with('}') && current_page.is_some() {
            current_page = None;
            continue;
        }

        if let Some(page) = current_page {
            if let Some(caps) = node_re.captures(&line) {
                let tag: u32 = caps[1].parse().unwrap_or(0);
                let src_line: usize = caps[2].parse().unwrap_or(0);
                let x_sp: i64 = caps[3].parse().unwrap_or(0);
                let y_sp: i64 = caps[4].parse().unwrap_or(0);
                if src_line > 0 {
                    raw_nodes.push((
                        tag,
                        SyncTexNode {
                            page,
                            line: src_line,
                            x_sp,
                            y_sp,
                        },
                    ));
                }
            }
        }
    }

    let preferred_tag = matched_tag.unwrap_or(1);
    let mut data = SyncTexData::default();

    for (tag, node) in &raw_nodes {
        if *tag == preferred_tag {
            data.line_to_page.entry(node.line).or_insert(node.page);
            data.nodes.push(*node);
        }
    }

    // Fallback: if no nodes matched preferred_tag, accept tag 1 or all nodes.
    if data.nodes.is_empty() && !raw_nodes.is_empty() {
        for (tag, node) in raw_nodes {
            if matched_tag.is_some() && tag != 1 {
                continue;
            }
            data.line_to_page.entry(node.line).or_insert(node.page);
            data.nodes.push(node);
        }
    }

    data
}

/// Resolves the 1-based PDF page corresponding to `line` in `file`.
///
/// Always returns a page number `>= 1` (defaults to `1` if SyncTeX data is unavailable).
pub fn forward_search(proj_dir: &Path, file: &str, line: usize) -> usize {
    let Some(synctex_path) = resolve_synctex_path(proj_dir, file) else {
        return 1;
    };

    let data = parse_synctex_file(&synctex_path, file);
    if data.line_to_page.is_empty() {
        return 1;
    }

    if let Some(&page) = data.line_to_page.get(&line) {
        return page.max(1);
    }

    // Nearest preceding line, or earliest available line if cursor is before first node.
    if let Some((_, &page)) = data.line_to_page.range(..=line).next_back() {
        return page.max(1);
    }

    data.line_to_page
        .values()
        .next()
        .copied()
        .unwrap_or(1)
        .max(1)
}

/// Resolves the 1-based editor source line closest to PDF coordinates `(x, y)` in points on `page`.
pub fn inverse_search(
    proj_dir: &Path,
    file: &str,
    page: usize,
    x: f64,
    y: f64,
) -> Result<usize, String> {
    let synctex_path = resolve_synctex_path(proj_dir, file)
        .ok_or_else(|| "SyncTeX file not found".to_string())?;

    let data = parse_synctex_file(&synctex_path, file);
    let x_sp = x * 65536.0;
    let y_sp = y * 65536.0;

    let closest = data
        .nodes
        .iter()
        .filter(|n| n.page == page)
        .min_by(|a, b| {
            let da = (a.x_sp as f64 - x_sp).powi(2) + (a.y_sp as f64 - y_sp).powi(2);
            let db = (b.x_sp as f64 - x_sp).powi(2) + (b.y_sp as f64 - y_sp).powi(2);
            da.total_cmp(&db)
        });

    closest
        .map(|n| n.line)
        .ok_or_else(|| format!("No SyncTeX coordinates found for page {page}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("natex_synctex_test_{name}_{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_gz(path: &Path, content: &str) {
        let f = File::create(path).unwrap();
        let mut enc = GzEncoder::new(f, Compression::default());
        enc.write_all(content.as_bytes()).unwrap();
        enc.finish().unwrap();
    }

    #[test]
    fn test_forward_and_inverse_search() {
        let dir = make_temp_dir("basic");
        let synctex_content = "\
SyncTeX Version:1
Input:1:/proj/main.tex
Input:2:/proj/chapters/intro.tex
Content:
{1
[1,10:655360,1310720:100,100,100
h1,25:1310720,2621440:100,100,100
}1
{2
[1,40:655360,655360:100,100,100
h2,15:1966080,1966080:100,100,100
}2
";
        write_gz(&dir.join("main.synctex.gz"), synctex_content);

        assert_eq!(forward_search(&dir, "main.tex", 10), 1);
        assert_eq!(forward_search(&dir, "main.tex", 30), 1);
        assert_eq!(forward_search(&dir, "main.tex", 40), 2);
        assert_eq!(forward_search(&dir, "chapters/intro.tex", 15), 2);

        // (10pt, 20pt) -> (655360, 1310720) sp -> line 10 on page 1
        let inv1 = inverse_search(&dir, "main.tex", 1, 10.0, 20.0).unwrap();
        assert_eq!(inv1, 10);

        // (20pt, 40pt) -> (1310720, 2621440) sp -> line 25 on page 1
        let inv2 = inverse_search(&dir, "main.tex", 1, 20.0, 40.0).unwrap();
        assert_eq!(inv2, 25);

        // Non-existent page
        assert!(inverse_search(&dir, "main.tex", 99, 10.0, 10.0).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
