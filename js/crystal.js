function drawCrystal() {
  const canvas = document.getElementById("mineral");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  function polygon(points, top, bottom, edge = "#8fffe78c") {
    const gradient = ctx.createLinearGradient(0, Math.min(...points.map(p => p[1])), 0, Math.max(...points.map(p => p[1])));
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  function shard(tip, left, ridge, right, base, dark = false) {
    polygon([tip, left, base, ridge], dark ? "#58eeb5" : "#c4fff1", "#22a778");
    polygon([tip, ridge, base, right], dark ? "#21c798" : "#55eabe", "#105c50");
    polygon([ridge, left, base], "#5be3a690", "#48fca544");
    polygon([tip, ridge, right], "#97ffdd", "#39c999");
  }

  ctx.save();
  ctx.shadowColor = "#5efac48a";
  ctx.shadowBlur = 12;
  shard([164, 129], [132, 204], [182, 198], [215, 227], [206, 310], true);
  shard([351, 118], [302, 196], [342, 190], [378, 220], [313, 315], true);
  shard([251, 36], [198, 129], [243, 145], [316, 119], [272, 320]);
  shard([131, 215], [127, 254], [168, 249], [192, 270], [219, 319]);
  shard([387, 220], [340, 241], [375, 262], [393, 255], [311, 320]);
  shard([270, 215], [229, 265], [263, 277], [303, 259], [269, 333], true);
  ctx.restore();

  const sparks = [[119, 147, 2], [393, 163, 3], [363, 73, 2], [184, 82, 2], [108, 274, 3], [416, 237, 2], [253, 348, 2], [333, 97, 1], [422, 303, 1]];
  for (const [x, y, radius] of sparks) {
    polygon([[x, y - radius * 2], [x + radius, y], [x, y + radius * 2], [x - radius, y]], "#d1ffeb", "#43c997", "#43c99740");
  }
}
