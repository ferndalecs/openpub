//! Dates that update (0.3.74): a run whose `field` is "date:<pattern>" shows today's date (or the
//! time) in the pattern Windows and Office use: d dd ddd dddd, M MM MMM MMMM, yy yyyy, h hh H HH,
//! m mm, s ss, t tt, and 'words'. The page draws them (web/render.js dateText); this is for a
//! Word document made without it, and for checking patterns read from a Publisher file.

const EN: ([&str; 7], [&str; 12]) = (
    ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
);
const CY: ([&str; 7], [&str; 12]) = (
    ["Dydd Sul", "Dydd Llun", "Dydd Mawrth", "Dydd Mercher", "Dydd Iau", "Dydd Gwener", "Dydd Sadwrn"],
    ["Ionawr", "Chwefror", "Mawrth", "Ebrill", "Mai", "Mehefin", "Gorffennaf", "Awst", "Medi", "Hydref", "Tachwedd", "Rhagfyr"],
);

/// A moment, as a clock on the wall shows it (`weekday`: 0 Sunday).
#[derive(Clone, Copy, Debug)]
pub struct Moment {
    pub year: u16,
    pub month: u16,
    pub day: u16,
    pub weekday: u16,
    pub hour: u16,
    pub minute: u16,
    pub second: u16,
}

#[cfg(windows)]
pub fn now() -> Moment {
    let mut t = windows_sys::Win32::Foundation::SYSTEMTIME { wYear: 0, wMonth: 1, wDayOfWeek: 0, wDay: 1, wHour: 0, wMinute: 0, wSecond: 0, wMilliseconds: 0 };
    // SAFETY: only fills in the structure it is given
    unsafe { windows_sys::Win32::System::SystemInformation::GetLocalTime(&mut t) };
    Moment { year: t.wYear, month: t.wMonth, day: t.wDay, weekday: t.wDayOfWeek, hour: t.wHour, minute: t.wMinute, second: t.wSecond }
}
#[cfg(not(windows))]
pub fn now() -> Moment {
    Moment { year: 2000, month: 1, day: 1, weekday: 6, hour: 0, minute: 0, second: 0 }
}

/// Whether `p` is a date pattern OpenPub takes: short, with something of a date in it, and
/// nothing that could break out of where it is written.
pub fn is_pattern(p: &str) -> bool {
    !p.is_empty() && p.chars().count() <= 60 && p.chars().any(|c| "dMyhHmst".contains(c)) && p.chars().all(|c| c.is_alphanumeric() || " ,./-:'".contains(c))
}
/// The pattern of a date field ("date:<pattern>").
pub fn pattern(field: Option<&str>) -> Option<&str> {
    field?.strip_prefix("date:").filter(|p| is_pattern(p))
}

pub fn text(pattern: &str, lcid: u32, t: Moment) -> String {
    let (days, months) = if lcid & 0x3ff == 0x52 { CY } else { EN };
    let short = |w: &str| w.trim_start_matches("Dydd ").chars().take(3).collect::<String>();
    let c: Vec<char> = pattern.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '\'' {
            i += 1;
            while i < c.len() && c[i] != '\'' {
                out.push(c[i]);
                i += 1;
            }
            i += 1;
            continue;
        }
        let n = c[i..].iter().take_while(|x| **x == c[i]).count();
        let two = |v: u16| if n >= 2 { format!("{v:02}") } else { v.to_string() };
        match c[i] {
            'd' if n >= 4 => out += days[t.weekday as usize % 7],
            'd' if n == 3 => out += &short(days[t.weekday as usize % 7]),
            'd' => out += &two(t.day),
            'M' if n >= 4 => out += months[(t.month.max(1) as usize - 1) % 12],
            'M' if n == 3 => out += &short(months[(t.month.max(1) as usize - 1) % 12]),
            'M' => out += &two(t.month),
            'y' if n >= 3 => out += &format!("{:04}", t.year),
            'y' => out += &format!("{:02}", t.year % 100),
            'h' => out += &two((t.hour + 11) % 12 + 1),
            'H' => out += &two(t.hour),
            'm' => out += &two(t.minute),
            's' => out += &two(t.second),
            't' => out += if t.hour < 12 { "am" } else { "pm" },
            x => (0..n).for_each(|_| out.push(x)),
        }
        i += n;
    }
    out
}

/// How page `number` (the first is 1) is numbered: its style and what it counts to, from the
/// publication's own (`Document::number_format`, `number_start`) and the sections up to it.
pub fn numbering(doc: &crate::model::Document, number: u32) -> (Option<&str>, u32) {
    let (mut format, mut n) = (doc.number_format.as_deref(), doc.number_start.max(1));
    for i in 1..number {
        n = n.saturating_add(1);
        if let Some(s) = doc.pages.get(i as usize).and_then(|p| p.section.as_ref()) {
            format = s.format.as_deref();
            if s.start > 0 {
                n = s.start;
            }
        }
    }
    (format, n)
}

/// A page's number as the publication shows it: 1, i, I, a or A.
pub fn page_number(doc: &crate::model::Document, number: u32) -> String {
    let (format, n) = numbering(doc, number);
    let roman = |mut n: u32| {
        let mut s = String::new();
        for (v, r) in [(1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")] {
            while n >= v {
                s += r;
                n -= v;
            }
        }
        s
    };
    let letters = |n: u32| {
        let k = ((n.max(1) - 1) / 26 + 1).min(20) as usize;
        String::from((b'a' + ((n.max(1) - 1) % 26) as u8) as char).repeat(k)
    };
    match format {
        Some("i") if n < 5000 => roman(n),
        Some("I") if n < 5000 => roman(n).to_uppercase(),
        Some("a") => letters(n),
        Some("A") => letters(n).to_uppercase(),
        _ => n.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_numbers() {
        let t = Moment { year: 2026, month: 12, day: 5, weekday: 6, hour: 15, minute: 7, second: 9 };
        assert_eq!(text("dddd, dd MMMM yyyy", 0x809, t), "Saturday, 05 December 2026");
        assert_eq!(text("ddd d MMM yy", 0x809, t), "Sat 5 Dec 26");
        assert_eq!(text("dddd, d MMMM yyyy", 0x452, t), "Dydd Sadwrn, 5 Rhagfyr 2026");
        assert_eq!(text("d/M/yyyy h:mm tt", 0x809, t), "5/12/2026 3:07 pm");
        assert_eq!(text("HH:mm:ss 'o''r d'", 0x809, t), "15:07:09 or d");
        assert!(is_pattern("dd.MM.yy") && !is_pattern("\"><x") && !is_pattern("") && !is_pattern(" - "));
        assert_eq!(pattern(Some("date:d MMM")), Some("d MMM"));
        assert_eq!(pattern(Some("page")), None);
        let mut d = crate::model::Document::default();
        assert_eq!(page_number(&d, 3), "3");
        d.number_start = 5;
        assert_eq!(page_number(&d, 1), "5");
        for (f, want) in [("i", "ix"), ("I", "IX"), ("a", "i"), ("A", "I")] {
            d.number_format = Some(f.into());
            assert_eq!(page_number(&d, 5), want);
        }
        d.number_format = Some("a".into());
        assert_eq!(page_number(&d, 23), "aa");
        // sections: i ii, then 1 2 3, one that carries on, then E F (tools/makeprobe26.vbs)
        let mut d = crate::model::Document { number_format: Some("i".into()), ..Default::default() };
        d.pages = vec![crate::model::Page::default(); 8];
        d.pages[2].section = Some(crate::model::Section { format: None, start: 1 });
        d.pages[5].section = Some(crate::model::Section::default());
        d.pages[6].section = Some(crate::model::Section { format: Some("A".into()), start: 5 });
        assert_eq!((1..=8).map(|n| page_number(&d, n)).collect::<Vec<_>>().join(" "), "i ii 1 2 3 4 E F");
    }
}
