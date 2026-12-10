import React, { useRef, useState } from 'react';
import { X, Upload, RotateCw, RotateCcw, User, CheckCircle2, AlertCircle } from 'lucide-react';
import type { CustomCharacterInfo } from '../game/customCharacterLoader';

interface CharacterDrawerProps {
  open: boolean;
  characterInfo: CustomCharacterInfo | null;
  loading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onUploadFile: (file: File) => void;
  onRotate90: () => void;
  onResetDefault: () => void;
}

export const CharacterDrawer: React.FC<CharacterDrawerProps> = ({
  open,
  characterInfo,
  loading,
  errorMessage,
  onClose,
  onUploadFile,
  onRotate90,
  onResetDefault,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  if (!open) return null;

  const handleFileList = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onUploadFile(files[0]);
  };

  return (
    <aside
      className="fixed right-3 top-[106px] md:top-[68px] bottom-[92px] z-30 w-[calc(100vw-24px)] max-w-[340px] bg-[#0B101D]/96 border border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
      aria-label="3D Character Customization"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">Main 3D Character</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          aria-label="Close Character Panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <p className="text-xs text-slate-400 leading-relaxed">
          Load your own 3D model directly from your device. It scales automatically to astronaut height and stays saved in your browser.
        </p>

        {/* Dropzone / File Picker */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFileList(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
            dragging
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-slate-700 hover:border-sky-500/70 bg-slate-900/60 hover:bg-slate-900'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".fbx,.glb,.gltf,.obj"
            className="hidden"
            onChange={(e) => {
              handleFileList(e.target.files);
              e.target.value = '';
            }}
          />
          <Upload className="w-6 h-6 text-sky-400 mx-auto mb-2" />
          <div className="text-xs font-semibold text-slate-100">
            {loading ? 'Loading 3D character...' : 'Choose or drop 3D model file'}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            Supports .fbx · .glb · .gltf · .obj
          </div>
        </div>

        {errorMessage && (
          <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Active Model Status & Alignment Controls */}
        {characterInfo ? (
          <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-3.5 space-y-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {characterInfo.name}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  .{characterInfo.ext.toUpperCase()} ·{' '}
                  {characterInfo.animationCount > 0
                    ? `${characterInfo.animationCount} anim clip${characterInfo.animationCount > 1 ? 's' : ''}`
                    : 'Procedural walk'}
                  {' · '}Facing {characterInfo.yawOffsetDeg}°
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onRotate90}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                title="Rotate character 90 degrees if facing sideways or backwards"
              >
                <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                <span>Turn 90°</span>
              </button>

              <button
                type="button"
                onClick={onResetDefault}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 hover:text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                <span>Default Suit</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-slate-900/60 border border-slate-800/80 px-3.5 py-3 text-xs text-slate-400">
            Currently using the built-in <span className="text-slate-200 font-medium">Blue Scarf Character</span>. You can also upload any custom <span className="font-mono text-sky-300">.fbx</span> / <span className="font-mono text-sky-300">.glb</span> model above anytime.
          </div>
        )}
      </div>
    </aside>
  );
};
