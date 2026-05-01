export async function exportReportToPdf(fileName: string) {
  if (typeof window === 'undefined') return;
  const { default: html2canvas } = await import('html2canvas');
  const { jsPDF } = await import('jspdf');
  const pages = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page'));
  if (!pages.length) throw new Error('No PDF pages found.');

  document.body.classList.add('exporting-pdf');
  try {
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [960, 540], compress: true });
    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      const canvas = await html2canvas(page, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: 960,
        windowHeight: 540
      });
      const image = canvas.toDataURL('image/jpeg', 0.96);
      if (index > 0) pdf.addPage([960, 540], 'landscape');
      pdf.addImage(image, 'JPEG', 0, 0, 960, 540);
    }
    pdf.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
  } finally {
    document.body.classList.remove('exporting-pdf');
  }
}
