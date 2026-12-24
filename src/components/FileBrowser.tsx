import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileCode, Image as ImageIcon, Search } from 'lucide-react';
import type { BotFileContent, BotFileEntry } from '../types';
import { formatBytes } from '../types';

interface FileBrowserProps {
  files: BotFileEntry[];
  loading: boolean;
  error: string | null;
}

export function FileBrowser({ files, loading, error }: FileBrowserProps) {
  const [selectedPath, setSelectedPath] = useState<string>('src/index.js');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [fileData, setFileData] = useState<BotFileContent | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const f of files) set.add(f.category);
    return Array.from(set);
  }, [files]);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (category !== 'All' && f.category !== category) return false;
      if (q && !f.path.toLowerCase().includes(q) && !f.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [files, search, category]);

  const selectedEntry = useMemo(
    () => files.find((f) => f.path === selectedPath) || null,
    [files, selectedPath]
  );

  useEffect(() => {
    if (!files.length) return;
    if (!files.some((f) => f.path === selectedPath)) {
      const preferred = files.find((f) => f.path === 'src/index.js') || files[0];
      setSelectedPath(preferred.path);
    }
  }, [files, selectedPath]);

  useEffect(() => {
    if (!selectedEntry || selectedEntry.binary) {
      setFileData(null);
      setFileError(null);
      setFileLoading(false);
      return;
    }

    let cancelled = false;
    setFileLoading(true);
    setFileError(null);
    fetch(`/api/bot-file?path=${encodeURIComponent(selectedEntry.path)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load file contents.');
        return res.json() as Promise<BotFileContent>;
      })
      .then((data) => {
        if (!cancelled) {
          setFileData(data);
          setFileLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFileError(err instanceof Error ? err.message : 'Failed to load file.');
          setFileLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedEntry]);

  const handleCopy = async () => {
    if (!fileData?.content) return;
    try {
      await navigator.clipboard.writeText(fileData.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  if (loading) {
    return (
      <div className="border border-[#252A38] bg-[#161923] rounded-xl p-8 text-sm text-[#9AA3B5]">
        Loading bot file tree...
      </div>
    );
  }

  if (error) {
    return (
      <div className="border border-[#ED4245]/40 bg-[#161923] rounded-xl p-6 text-sm text-[#F4A6A8]">
        {error}
      </div>
    );
  }

  return (
    <div className="border border-[#252A38] bg-[#161923] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-[300px_1fr] min-h-[520px]">
      {/* File List Sidebar */}
      <div className="border-b lg:border-b-0 lg:border-r border-[#252A38] flex flex-col max-h-[560px]">
        <div className="p-3 border-b border-[#252A38] flex flex-col gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#6E778B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter files..."
              className="w-full bg-[#0F1117] border border-[#252A38] rounded-md pl-9 pr-3 py-2 text-xs text-[#F1F3F5] placeholder:text-[#6E778B] focus:outline-none focus:border-[#5865F2]"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-[#5865F2] text-white'
                    : 'text-[#9AA3B5] hover:text-white hover:bg-[#1F2433]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto flex-1 divide-y divide-[#1D2130]">
          {filteredFiles.length === 0 ? (
            <div className="p-4 text-xs text-[#6E778B]">No matching files.</div>
          ) : (
            filteredFiles.map((file) => {
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#212638] text-white' : 'text-[#B8C0D0] hover:bg-[#1B1F2C]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {file.binary ? (
                      <ImageIcon className="w-3.5 h-3.5 text-[#8A94A8] shrink-0" />
                    ) : (
                      <FileCode className="w-3.5 h-3.5 text-[#8A94A8] shrink-0" />
                    )}
                    <span className="font-mono text-xs truncate">{file.path}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#6E778B] tabular-nums shrink-0">
                    {formatBytes(file.size)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* File Content Viewer */}
      <div className="flex flex-col min-w-0 max-h-[560px]">
        <div className="px-4 py-3 border-b border-[#252A38] flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2">
            <span className="font-mono text-xs font-medium text-white truncate">
              {selectedEntry?.path || 'Select a file'}
            </span>
            {selectedEntry && (
              <>
                <span className="text-[#4B5368]" aria-hidden="true">·</span>
                <span className="text-xs text-[#8A94A8] tabular-nums whitespace-nowrap shrink-0">
                  {formatBytes(selectedEntry.size)}
                </span>
                {fileData && !selectedEntry.binary && (
                  <>
                    <span className="text-[#4B5368]" aria-hidden="true">·</span>
                    <span className="text-xs text-[#8A94A8] tabular-nums whitespace-nowrap shrink-0">
                      {fileData.lines} lines
                    </span>
                  </>
                )}
              </>
            )}
          </div>

          {selectedEntry && !selectedEntry.binary && (
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1.5 text-xs font-medium bg-[#222738] hover:bg-[#2C3349] text-[#E6E9F0] rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#57F287]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-auto bg-[#0C0E14] p-4">
          {selectedEntry?.binary ? (
            <div className="h-full min-h-[300px] flex flex-col items-center justify-center gap-4 text-center">
              <div className="w-24 h-24 rounded-xl bg-[#161923] border border-[#252A38] flex items-center justify-center">
                <img
                  src={`/api/bot-file?path=${encodeURIComponent(selectedEntry.path)}`}
                  alt={selectedEntry.path}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 object-contain"
                />
              </div>
              <div className="text-xs text-[#9AA3B5] flex flex-col gap-1">
                <span className="font-mono text-white">{selectedEntry.path}</span>
                <span>Animated WebP emoji asset bundled in archive</span>
              </div>
            </div>
          ) : fileLoading ? (
            <div className="text-xs text-[#6E778B] font-mono">Loading file contents...</div>
          ) : fileError ? (
            <div className="text-xs text-[#F4A6A8]">{fileError}</div>
          ) : (
            <pre className="font-mono text-xs leading-6 text-[#D8DEE9] whitespace-pre overflow-x-auto tabular-nums">
              {fileData?.content || ''}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
