import { useState, useRef, useEffect } from 'react'
import { Upload, X, Check, Image as ImageIcon, ZoomIn, ZoomOut, AlertCircle } from 'lucide-react'
import { validateImageFile } from '../../utils/validationUtils'
import LoadingButton from './LoadingButton'

export default function AvatarUploadModal({ isOpen, onClose, onSave, isUploading }) {
  const [selectedFile, setSelectedFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState(null)
  const fileInputRef = useRef(null)
  const canvasRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !isUploading) {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isUploading, onClose])

  if (!isOpen) return null

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    setError(null)
    const validation = validateImageFile(file, 5)
    if (!validation.isValid) {
      setError(validation.message)
      return
    }

    setSelectedFile(file)
    const reader = new FileReader()
    reader.onload = () => {
      setPreviewUrl(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleCropAndSave = () => {
    if (!previewUrl) {
      setError('Please select an image first.')
      return
    }

    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = previewUrl
    img.onload = () => {
      const canvas = canvasRef.current || document.createElement('canvas')
      canvas.width = 300
      canvas.height = 300
      const ctx = canvas.getContext('2d')

      if (ctx) {
        ctx.clearRect(0, 0, 300, 300)
        ctx.save()
        // Draw circular clipping path
        ctx.beginPath()
        ctx.arc(150, 150, 150, 0, Math.PI * 2)
        ctx.closePath()
        ctx.clip()

        // Calculate aspect ratio crop & zoom scale
        const minDim = Math.min(img.width, img.height)
        const scale = (300 / minDim) * zoom
        const width = img.width * scale
        const height = img.height * scale
        const x = (300 - width) / 2
        const y = (300 - height) / 2

        ctx.drawImage(img, x, y, width, height)
        ctx.restore()

        canvas.toBlob((blob) => {
          if (blob) {
            const croppedFile = new File([blob], selectedFile?.name || 'avatar.jpg', {
              type: 'image/jpeg',
            })
            const croppedDataUrl = canvas.toDataURL('image/jpeg', 0.85)
            onSave(croppedFile, croppedDataUrl)
          }
        }, 'image/jpeg', 0.85)
      }
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUploading) onClose?.()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-upload-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#111215] border border-[#27272A] rounded-none max-w-md w-full p-5 sm:p-6 space-y-5 shadow-2xl relative"
      >
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#27272A] pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-[#FFB900]" />
            <h3 id="avatar-upload-modal-title" className="font-display-lg text-lg font-bold text-white uppercase tracking-wider">
              Upload Profile Photo
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            aria-label="Close Avatar Modal"
            className="w-11 h-11 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-none text-[#A1A1AA] hover:text-white hover:bg-[#18181B] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-none text-xs text-[#EF4444] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Hidden Canvas for Cropping */}
        <canvas ref={canvasRef} className="hidden" />

        {/* Upload Dropzone / Image Preview */}
        {!previewUrl ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full border-2 border-dashed border-[#27272A] hover:border-[#FFB900] rounded-none p-8 text-center space-y-3 cursor-pointer transition-colors bg-[#18181B]/50 group"
          >
            <div className="w-14 h-14 rounded-none bg-[#FFB900]/10 border border-[#FFB900]/30 flex items-center justify-center mx-auto text-[#FFB900] group-hover:scale-110 transition-transform">
              <Upload className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-white uppercase tracking-wider">
                Click to select profile picture
              </p>
              <p className="text-[11px] text-[#A1A1AA]">
                Supports JPG, PNG, or WebP (Max size: 5MB)
              </p>
            </div>
          </button>
        ) : (
          <div className="space-y-4 text-center">
            {/* Circular Crop Frame Overlay */}
            <div className="relative w-48 h-48 mx-auto rounded-none overflow-hidden border-2 border-[#FFB900] bg-[#18181B]">
              <img
                src={previewUrl}
                alt="Avatar Crop Preview"
                className="w-full h-full object-cover transition-transform duration-150"
                style={{ transform: `scale(${zoom})` }}
              />
              <div className="absolute inset-0 rounded-none border-2 border-dashed border-white/40 pointer-events-none" />
            </div>

            {/* Zoom Slider Controls */}
            <div className="flex items-center justify-center gap-3 text-xs text-[#A1A1AA] max-w-xs mx-auto">
              <ZoomOut className="w-4 h-4 text-[#A1A1AA]" />
              <input
                type="range"
                min="0.8"
                max="2.0"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                className="w-full h-1 bg-[#18181B] rounded-none appearance-none cursor-pointer accent-[#FFB900]"
              />
              <ZoomIn className="w-4 h-4 text-[#FFB900]" />
            </div>

            <button
              type="button"
              onClick={() => {
                setPreviewUrl(null)
                setSelectedFile(null)
                setZoom(1)
              }}
              className="min-h-[44px] inline-flex items-center px-3 text-[11px] font-bold text-[#A1A1AA] hover:text-[#FFB900] underline uppercase tracking-wider cursor-pointer"
            >
              Choose different image
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/jpg"
          onChange={handleFileSelect}
          className="hidden"
        />

        {/* Action Buttons */}
        <div className="flex gap-3 pt-2 border-t border-[#27272A]">
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="flex-1 py-2.5 bg-[#18181B] hover:bg-[#27272A] text-[#A1A1AA] border border-[#27272A] rounded-none text-xs font-bold uppercase transition-colors min-h-[44px]"
          >
            Cancel
          </button>
          <LoadingButton
            type="button"
            onClick={handleCropAndSave}
            loading={isUploading}
            disabled={!previewUrl}
            loadingText="Uploading..."
            icon={Check}
            className="flex-1 py-2.5 min-h-[44px]"
          >
            Save Profile Photo
          </LoadingButton>
        </div>

      </div>
    </div>
  )
}
