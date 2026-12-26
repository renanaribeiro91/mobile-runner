export const seconds = since => { const total = Math.round((Date.now() - since) / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; };
