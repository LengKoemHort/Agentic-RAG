import os
import librosa
import soundfile as sf
from faster_whisper import WhisperModel
from django.conf import settings

ALLOWED_EXTENSIONS = {"wav", "webm"}

# Global model instance (load once)
_whisper_model = None
_model_load_error = None  # Cache model loading errors

def check_model_integrity(model_path):
    """
    Check if the Whisper model files exist and appear valid
    Returns: (is_valid, error_message)
    """
    if not os.path.exists(model_path):
        return False, f"Model directory not found: {model_path}"
    
    # Check for required model files
    required_files = {
        'model.bin': {'min_size': 100_000_000},  # At least 100MB
        'config.json': {'min_size': 100},  # At least 100 bytes
        'vocabulary.json': {'min_size': 1000},  # At least 1KB
    }
    
    for filename, requirements in required_files.items():
        file_path = os.path.join(model_path, filename)
        
        if not os.path.exists(file_path):
            return False, f"Required model file missing: {filename}"
        
        file_size = os.path.getsize(file_path)
        if file_size < requirements['min_size']:
            return False, (
                f"Model file '{filename}' appears incomplete or corrupted. "
                f"Size: {file_size:,} bytes (expected at least {requirements['min_size']:,} bytes). "
                f"Please re-download the model."
            )
    
    # All checks passed
    return True, None

def get_transcription_model():
    global _whisper_model, _model_load_error
    
    # If we previously failed to load, don't retry every time
    if _model_load_error is not None:
        raise Exception(_model_load_error)
    
    if _whisper_model is None:
        base_model_path = os.path.join(settings.BASE_DIR, "models/whisper-base-khmer-ct2")
        
        # Find the actual model in snapshots directory (DVC structure)
        snapshot_ref_file = os.path.join(base_model_path, "refs", "main")
        if os.path.exists(snapshot_ref_file):
            with open(snapshot_ref_file, "r") as f:
                snapshot_hash = f.read().strip()
            model_path = os.path.join(base_model_path, "snapshots", snapshot_hash)
        else:
            # Fallback: look for any directory with model.bin
            snapshots_dir = os.path.join(base_model_path, "snapshots")
            if os.path.exists(snapshots_dir):
                for snapshot in os.listdir(snapshots_dir):
                    candidate = os.path.join(snapshots_dir, snapshot)
                    if os.path.isdir(candidate) and os.path.exists(os.path.join(candidate, "model.bin")):
                        model_path = candidate
                        break
                else:
                    model_path = base_model_path
            else:
                model_path = base_model_path
        
        print(f"Loading Whisper model from: {model_path}")
        
        # Check model integrity first
        is_valid, error_msg = check_model_integrity(model_path)
        if not is_valid:
            _model_load_error = (
                f"Voice transcription unavailable: {error_msg} "
                "Please contact support to reinstall the model."
            )
            print(f"✗ Model integrity check failed: {error_msg}")
            raise Exception(_model_load_error)
        
        print("✓ Model integrity check passed")
        
        # Check GPU availability first
        gpu_available = False
        try:
            import torch
            gpu_available = torch.cuda.is_available()
            if gpu_available:
                print(f"✓ GPU detected: {torch.cuda.get_device_name(0)}")
            else:
                print("⚠ No GPU detected, will use CPU")
        except ImportError:
            print("⚠ PyTorch not available, will attempt GPU anyway")
            gpu_available = None  # Unknown, let whisper try
        
        # Try GPU first if available, fallback to CPU
        if gpu_available or gpu_available is None:
            try:
                print("Attempting to load Whisper model on GPU...")
                _whisper_model = WhisperModel(
                    model_path,
                    device="cuda",
                    compute_type="float16",
                    local_files_only=True
                )
                print("✓ Whisper model loaded on GPU successfully")
            except Exception as e:
                print(f"⚠ GPU loading failed ({e}), falling back to CPU...")
                try:
                    _whisper_model = WhisperModel(
                        model_path,
                        device="cpu",
                        compute_type="int8",
                        local_files_only=True
                    )
                    print("✓ Whisper model loaded on CPU")
                except Exception as cpu_error:
                    error_msg = (
                        f"Failed to load Whisper model on both GPU and CPU. "
                        f"The model files may be corrupted. Error: {str(cpu_error)}"
                    )
                    _model_load_error = error_msg
                    print(f"✗ {error_msg}")
                    raise Exception(error_msg)
        else:
            # GPU not available, load directly on CPU
            print("Loading Whisper model on CPU...")
            try:
                _whisper_model = WhisperModel(
                    model_path,
                    device="cpu",
                    compute_type="int8",
                    local_files_only=True
                )
                print("✓ Whisper model loaded on CPU")
            except Exception as e:
                error_msg = (
                    f"Failed to load Whisper model on CPU. "
                    f"The model files may be corrupted. Error: {str(e)}"
                )
                _model_load_error = error_msg
                print(f"✗ {error_msg}")
                raise Exception(error_msg)
    return _whisper_model

def allowed_file(filename):
    """Check if file has allowed extension or content type"""
    # If no extension, assume it's valid (Django stripped it)
    if "." not in filename:
        return True
    
    ext = filename.rsplit(".", 1)[1].lower()
    
    # Allow Django's temporary upload files (.upload extension)
    if ext == "upload":
        return True
    
    return ext in ALLOWED_EXTENSIONS


def resample_audio(audio):
    try:
        waveform, sample_rate = librosa.load(audio, sr=None)
        if waveform is None or sample_rate is None:
            raise ValueError("Failed to load audio file")

        target_sample_rate = 16000
        if sample_rate != target_sample_rate:
            waveform = librosa.resample(
                waveform, orig_sr=sample_rate, target_sr=target_sample_rate
            )
            sample_rate = target_sample_rate

        resampled_path = os.path.join(
            settings.MEDIA_ROOT, f"resampled_{os.path.splitext(os.path.basename(audio))[0]}.wav"
        )
        sf.write(resampled_path, waveform, sample_rate, format='WAV', subtype='PCM_16')
        return resampled_path
    except Exception as e:
        raise e


def audio_prompt_response(audio):
    try:
        model = get_transcription_model()
        resampled_audio = resample_audio(audio)
        
        # Transcribe with Whisper
        segments, info = model.transcribe(
            resampled_audio,
            language="km",  # Set to "km" for Khmer, or None for auto-detection
            beam_size=10,  # Increased for RTX 5090 (better accuracy)
            vad_filter=True,  # Voice Activity Detection
            word_timestamps=False,
            best_of=5  # Use best of 5 candidates (higher quality)
        )
        
        # Combine all segments into full transcription
        transcription = " ".join([segment.text.strip() for segment in segments])
        
        # Clean up resampled file
        if os.path.exists(resampled_audio):
            os.remove(resampled_audio)
        
        return transcription.strip()
    except FileNotFoundError as e:
        print(f"Model not found: {e}")
        raise Exception("Voice transcription is currently unavailable. The speech recognition model is not installed.")
    except Exception as e:
        error_msg = str(e)
        print(f"Error in audio processing: {error_msg}")
        
        # Provide user-friendly error messages
        if "model.bin is incomplete" in error_msg or "failed to read" in error_msg:
            raise Exception(
                "Voice transcription is currently unavailable. "
                "The speech recognition model is corrupted and needs to be reinstalled. "
                "Please contact support or use text input instead."
            )
        elif "model" in error_msg.lower():
            raise Exception(
                "Voice transcription is currently unavailable. "
                "There was an issue loading the speech recognition model. "
                "Please use text input instead."
            )
        else:
            raise Exception(f"Voice transcription failed: {error_msg}")






