// โหลดเฉพาะเมื่อเลือกไฟล์ PDF (pdf.js ใหญ่) · ใช้ build legacy ให้มือถือรุ่นเก่าเปิดได้ · worker อยู่ในเว็บเราเอง
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { readPdf } from './pdfRead'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export default (bytes) => readPdf(pdfjs, bytes)
