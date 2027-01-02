// Marks as SVG files, drawn for the tests and the pictures: a light one, a dark one, and one saved with a style sheet.
const DRAWING = '<path fill="FILL" d="M12 8h10v34h20v10H12z"/><circle fill="FILL" cx="78" cy="30" r="22"/><path fill="FILL" d="M112 8h42v10h-16v34h-10V18h-16z"/>';
const around = (inside: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 166 60">${inside}</svg>`;

/** `run` keeps a file from being the same as another run's, which the library would recognise. */
export const mark = (fill: string, run: string) => Buffer.from(around(`<title>${run}</title>${DRAWING.replaceAll('FILL', fill)}`));
export const styledMark = (run: string) => Buffer.from(around(`<title>${run}</title><style>.a{fill:#ffffff}</style><g class="a">${DRAWING.replaceAll(' fill="FILL"', '')}</g>`));
export const svgFile = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/svg+xml', buffer });
