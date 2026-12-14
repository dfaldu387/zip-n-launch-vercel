// Phone photos are 4-12 MB; shrink to a 1600px JPEG (a few hundred KB) before upload.
export const shrinkPhoto = async (file) => {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob) throw new Error('Could not read that photo.');
    return blob;
};

// A short random file name for an uploaded photo.
export const newPhotoName = () => {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return `${Date.now()}-${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}.jpg`;
};
