#![allow(dead_code)]
//! Builders shared by the tests: a PNG, a GLB, and a small manifest.

pub fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 {
                0xedb8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
        }
    }
    !c
}

pub fn png_with_chunks(w: u32, h: u32, extra: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let chunk = |out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]| {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let mut body = kind.to_vec();
        body.extend_from_slice(data);
        out.extend_from_slice(&body);
        out.extend_from_slice(&crc32(&body).to_be_bytes());
    };
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    for (kind, data) in extra {
        chunk(&mut out, kind, data);
    }
    chunk(
        &mut out,
        b"IDAT",
        &[0x78, 0x01, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01],
    );
    chunk(&mut out, b"IEND", &[]);
    out
}

pub fn png(w: u32, h: u32) -> Vec<u8> {
    png_with_chunks(w, h, &[])
}

// ---- JPEG and WebP builders (feature 018): structure only, no real image data ----

pub fn seg(marker: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![0xff, marker];
    out.extend_from_slice(&((body.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(body);
    out
}

/// A TIFF block (as in an EXIF segment) whose IFD0 holds an orientation and, when `gps`, the GPS pointer.
pub fn tiff(gps: bool, big_endian: bool) -> Vec<u8> {
    let u16b = |v: u16| {
        if big_endian {
            v.to_be_bytes()
        } else {
            v.to_le_bytes()
        }
    };
    let u32b = |v: u32| {
        if big_endian {
            v.to_be_bytes()
        } else {
            v.to_le_bytes()
        }
    };
    let mut t = if big_endian {
        b"MM\0*".to_vec()
    } else {
        b"II*\0".to_vec()
    };
    t.extend_from_slice(&u32b(8));
    let entries: u16 = if gps { 2 } else { 1 };
    t.extend_from_slice(&u16b(entries));
    // orientation: tag 0x0112, SHORT, count 1, value 1
    t.extend_from_slice(&u16b(0x0112));
    t.extend_from_slice(&u16b(3));
    t.extend_from_slice(&u32b(1));
    t.extend_from_slice(&u16b(1));
    t.extend_from_slice(&[0, 0]);
    if gps {
        let gps_ifd_at = 8 + 2 + 12 * 2 + 4;
        t.extend_from_slice(&u16b(0x8825));
        t.extend_from_slice(&u16b(4));
        t.extend_from_slice(&u32b(1));
        t.extend_from_slice(&u32b(gps_ifd_at as u32));
    }
    t.extend_from_slice(&u32b(0)); // no next IFD
    if gps {
        t.extend_from_slice(&u16b(0)); // an empty GPS IFD
        t.extend_from_slice(&u32b(0));
    }
    t
}

pub fn app1_exif(gps: bool) -> Vec<u8> {
    let mut body = b"Exif\0\0".to_vec();
    body.extend_from_slice(&tiff(gps, false));
    seg(0xe1, &body)
}

pub fn app1_xmp(text: &str) -> Vec<u8> {
    let mut body = b"http://ns.adobe.com/xap/1.0/\0".to_vec();
    body.extend_from_slice(text.as_bytes());
    seg(0xe1, &body)
}

pub struct Jpeg {
    pub w: u16,
    pub h: u16,
    pub sof: u8,
    pub precision: u8,
    pub components: u8,
    pub extra: Vec<Vec<u8>>,
    pub dqt: bool,
    pub dht: bool,
    pub scans: usize,
    pub eoi: bool,
    pub trailing: Vec<u8>,
}

impl Jpeg {
    pub fn new(w: u16, h: u16) -> Self {
        Jpeg {
            w,
            h,
            sof: 0xc0,
            precision: 8,
            components: 3,
            extra: vec![],
            dqt: true,
            dht: true,
            scans: 1,
            eoi: true,
            trailing: vec![],
        }
    }
    pub fn bytes(&self) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8];
        out.extend_from_slice(&seg(0xe0, b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0"));
        for e in &self.extra {
            out.extend_from_slice(e);
        }
        if self.dqt {
            let mut q = vec![0u8];
            q.extend_from_slice(&[16u8; 64]);
            out.extend_from_slice(&seg(0xdb, &q));
        }
        let mut sof = vec![self.precision];
        sof.extend_from_slice(&self.h.to_be_bytes());
        sof.extend_from_slice(&self.w.to_be_bytes());
        sof.push(self.components);
        for i in 0..self.components {
            sof.extend_from_slice(&[i + 1, 0x11, 0]);
        }
        out.extend_from_slice(&seg(self.sof, &sof));
        if self.dht {
            let mut t = vec![0x00u8];
            let mut counts = [0u8; 16];
            counts[0] = 2;
            t.extend_from_slice(&counts);
            t.extend_from_slice(&[0, 1]);
            out.extend_from_slice(&seg(0xc4, &t));
        }
        for _ in 0..self.scans {
            let mut sos = vec![self.components];
            for i in 0..self.components {
                sos.extend_from_slice(&[i + 1, 0x00]);
            }
            sos.extend_from_slice(&[0, 63, 0]);
            out.extend_from_slice(&seg(0xda, &sos));
            out.extend_from_slice(&[0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]);
            // entropy data with stuffing and a restart marker
        }
        if self.eoi {
            out.extend_from_slice(&[0xff, 0xd9]);
        }
        out.extend_from_slice(&self.trailing);
        out
    }
}

pub fn jpeg(w: u16, h: u16) -> Vec<u8> {
    Jpeg::new(w, h).bytes()
}

pub fn riff(chunks: &[(&[u8; 4], Vec<u8>)]) -> Vec<u8> {
    let mut body = b"WEBP".to_vec();
    for (id, data) in chunks {
        body.extend_from_slice(*id);
        body.extend_from_slice(&(data.len() as u32).to_le_bytes());
        body.extend_from_slice(data);
        if data.len() % 2 == 1 {
            body.push(0);
        }
    }
    let mut out = b"RIFF".to_vec();
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

pub fn vp8(w: u16, h: u16) -> Vec<u8> {
    let mut d = vec![0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a];
    d.extend_from_slice(&w.to_le_bytes());
    d.extend_from_slice(&h.to_le_bytes());
    d.extend_from_slice(&[0, 0, 0, 0]);
    d
}

pub fn vp8l(w: u32, h: u32) -> Vec<u8> {
    let bits = (w - 1) | ((h - 1) << 14);
    let mut d = vec![0x2f];
    d.extend_from_slice(&bits.to_le_bytes());
    d.extend_from_slice(&[0, 0]);
    d
}

pub fn vp8x(flags: u8, w: u32, h: u32) -> Vec<u8> {
    let mut d = vec![flags, 0, 0, 0];
    d.extend_from_slice(&(w - 1).to_le_bytes()[..3]);
    d.extend_from_slice(&(h - 1).to_le_bytes()[..3]);
    d
}

pub fn webp_lossy(w: u16, h: u16) -> Vec<u8> {
    riff(&[(b"VP8 ", vp8(w, h))])
}

pub fn webp_lossless(w: u32, h: u32) -> Vec<u8> {
    riff(&[(b"VP8L", vp8l(w, h))])
}
