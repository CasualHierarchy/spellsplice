let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

const workerScope = self as unknown as {
    onmessage: ((event: MessageEvent<ImageBitmap>) => void) | null;
    postMessage: (message: unknown) => void;
};

workerScope.onmessage = async (event: MessageEvent<ImageBitmap>) => {
    const bitmap = event.data;

    try {
        if (!canvas || !ctx ||
            canvas.width !== bitmap.width ||
            canvas.height !== bitmap.height) {
            canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            ctx = canvas.getContext('2d');

            if (!ctx) {
                throw new Error('Could not create worker canvas.');
            }
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();

        const blob = await canvas.convertToBlob({ type: 'image/png' });
        workerScope.postMessage({ blob });
    } catch (error) {
        bitmap.close();
        workerScope.postMessage({
            error: error instanceof Error ? error.message : String(error),
        });
    }
};