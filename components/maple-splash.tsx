"use client";

import styles from "./startup.module.css";

/** A single, finite entrance: a maple leaf settles, then the water reveals its reflection. */
export function MapleSplash({ still = false }: { still?: boolean }) {
  return <div className={`${styles.water} ${still ? styles.still : ""}`} aria-label="红枫落在绿色涟漪上，水中浮现 My World，My Life ——float">
    <div className={styles.light} />
    <div className={styles.rippleField} aria-hidden="true">{[0, 1, 2, 3].map(i => <i key={i} style={{ animationDelay: `${1.15 + i * 0.28}s` }} />)}</div>
    <svg className={styles.leaf} viewBox="0 0 180 200" aria-hidden="true">
      <defs><linearGradient id="maple-red" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f26b42" /><stop offset=".5" stopColor="#bc332e" /><stop offset="1" stopColor="#772d2b" /></linearGradient></defs>
      <path fill="url(#maple-red)" d="M91 157 48 169 54 151 14 132 30 121 5 89 38 95 32 66 60 83 70 35 83 49 99 5 110 55 128 39 130 86 159 67 153 99 177 94 158 124 169 134 127 150 130 165 102 157 99 189 92 191Z" />
      <g fill="none" stroke="#f2ab73" strokeWidth="1.1" opacity=".55"><path d="M96 177 100 37M98 140 43 109M98 139 142 106M99 113 75 73M100 115 121 77M97 151 63 151M98 151 127 141" /></g>
    </svg>
    <div className={styles.motto}><div>My World，My Life</div><span>——float</span></div>
    <div className={styles.reflection} aria-hidden="true"><div>My World，My Life</div><span>——float</span></div>
  </div>;
}
