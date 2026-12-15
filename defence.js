// ===================== defence: keyframe animations =====================
//
// Each animated slide is described by a list of complete states ("keyframes").
// Keyframe 0 is shown when the slide is entered without fragments; keyframe i
// is shown after the i-th (invisible) fragment. Since every keyframe is a full
// state, stepping backwards or re-entering a slide always renders correctly.

function kfHighlight(element) {
    element.classList.remove("highlight-animate");
    void element.offsetWidth; // trigger reflow
    element.classList.add("highlight-animate");
}

const KF_SLIDES = [];

function keyframes(section, count, render) {
    section.dataset.kfId = KF_SLIDES.length;
    KF_SLIDES.push({ section, count, render });
    for (let i = 0; i < count - 1; i++) {
        const span = document.createElement("span");
        span.className = "fragment kf";
        span.dataset.fragmentIndex = i;
        section.appendChild(span);
    }
    let last = -1;
    const update = () => {
        if (Reveal.getCurrentSlide() !== section) return;
        const f = Reveal.getIndices().f;
        const k = Math.max(0, Math.min((typeof f === "number" ? f : -1) + 1, count - 1));
        if (k === last) return;
        render(k, last);
        last = k;
    };
    ["ready", "slidechanged", "fragmentshown", "fragmenthidden"].forEach(e => Reveal.on(e, update));
    render(0, -1);
    last = 0;
    if (Reveal.isReady && Reveal.isReady()) update();
}

// Print mode (?print-pdf): reveal clones each slide once per fragment step, but
// the render functions above are bound to the original DOM. Render every step
// into the original and copy the result into the corresponding clone.
Reveal.on("pdf-ready", () => {
    KF_SLIDES.forEach(({ section, count, render }) => {
        document.querySelectorAll(`section[data-kf-id="${section.dataset.kfId}"]`).forEach(copy => {
            if (copy === section) return;
            const k = Math.min(copy.querySelectorAll(".fragment.kf.visible").length, count - 1);
            const state = [...copy.querySelectorAll(".fragment")].map(f => f.className);
            render(k, -1);
            copy.replaceChildren(...[...section.childNodes].map(n => n.cloneNode(true)));
            copy.querySelectorAll(".fragment").forEach((f, i) => (f.className = state[i]));
            copy.querySelectorAll(".highlight-animate").forEach(e => e.classList.remove("highlight-animate"));
        });
        render(0, -1);
    });
});

// ---------------------------------------------------------------------------
// The example program of Paper I (notes.txt), as a tiny TSO interpreter.

const PIVOT_PROGRAM = [
    null, // lines are 1-indexed; line 7 means "terminated"
    { text: "if y == 0:", read: "y", eq: 0, yes: 2, no: 4 },
    { text: "    y = 1", write: "y", val: 1, next: 3 },
    { text: "    x = 1", write: "x", val: 1, next: 7 },
    { text: "elif x == 1:", read: "x", eq: 1, yes: 5, no: 7 },
    { text: "    x = 0", write: "x", val: 0, next: 6 },
    { text: "    assert(x == 0)", read: "x", eq: 0, yes: 7, no: 7, assert: true },
];

const pvClone = obj => JSON.parse(JSON.stringify(obj));

// TSO read: latest own buffered write, otherwise shared memory
function pvRead(world, thread, variable) {
    for (let i = thread.buf.length - 1; i >= 0; i--) {
        if (thread.buf[i][0] === variable) return thread.buf[i][1];
    }
    return world.mem[variable];
}

function pvExec(world, id) {
    const t = world.threads.find(t => t.id === id);
    const ins = PIVOT_PROGRAM[t.line];
    if (!ins) return;
    if (ins.write) {
        t.buf.push([ins.write, ins.val]);
        t.line = ins.next;
    } else {
        const v = pvRead(world, t, ins.read);
        const ok = v === ins.eq;
        t.info = `reads ${ins.read} = ${v}`;
        if (ins.assert && !ok) t.status = "error";
        t.line = ok ? ins.yes : ins.no;
    }
}

function pvPropagate(world, id) {
    const t = world.threads.find(t => t.id === id);
    const [variable, value] = t.buf.shift();
    world.mem[variable] = value;
}

// Build keyframes: steps is a list of functions mutating a copy of the world.
function pvStory(init, steps) {
    const frames = [pvClone(init)];
    let world = pvClone(init);
    for (const step of steps) {
        world.note = "";
        world.noteBig = false;
        world.threads.forEach(t => delete t.info);
        step(world, id => world.threads.find(t => t.id === id));
        frames.push(pvClone(world));
    }
    return frames;
}

function pvBuild(section, threads) {
    const root = section.querySelector(".pv");

    const code = document.createElement("div");
    code.className = "pv-code";
    for (let i = 1; i < PIVOT_PROGRAM.length; i++) {
        const line = document.createElement("div");
        line.className = "pv-line";
        line.innerHTML = `<span class="pv-gutter"></span><span class="pv-no">${i}</span><span class="pv-text"></span>`;
        line.querySelector(".pv-text").textContent = PIVOT_PROGRAM[i].text;
        code.appendChild(line);
    }

    const lanes = document.createElement("div");
    lanes.className = "pv-lanes";
    threads.forEach(t => {
        const lane = document.createElement("div");
        lane.className = "pv-lane";
        lane.dataset.id = t.id;
        lane.innerHTML = `
            <div class="pv-label"></div>
            <div class="pv-buf"><div class="fifo-box outer"><div class="fifo-box inner"></div></div></div>
            <div class="pv-status"></div>
            <div class="pv-info"></div>`;
        lanes.appendChild(lane);
    });

    const mem = document.createElement("div");
    mem.className = "pv-mem";
    mem.innerHTML = `
        <div class="oval" style="top: 80cqh"></div>
        <div class="straight center"><code data-var="x"></code><br><code data-var="y"></code></div>
        <div class="oval center" style="top: 0cqh">Memory</div>`;

    root.append(code, lanes, mem);
    const note = document.createElement("div");
    note.className = "pv-note";
    root.after(note);
}

function pvRender(section, frames) {
    return (k, last) => {
        const s = frames[k];
        const prev = last >= 0 ? frames[last] : null;
        const forward = last >= 0 && k === last + 1;

        // lane order, top to bottom = order in which the threads start; lanes slide to their new place
        const order = s.order || s.threads.map(t => t.id);
        const laneEls = [...section.querySelectorAll(".pv-lane")];
        const tops = laneEls.map(l => l.offsetTop);
        order.forEach((id, i) => (section.querySelector(`.pv-lane[data-id="${id}"]`).style.order = i));
        if (last >= 0) {
            laneEls.forEach((l, i) => {
                const dy = tops[i] - l.offsetTop;
                if (Math.abs(dy) > 1) {
                    l.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }],
                        { duration: 600, easing: "ease-in-out" });
                }
            });
        }
        const threads = [...s.threads].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

        // code: thread tokens in the gutter
        const lines = section.querySelectorAll(".pv-line");
        lines.forEach(l => {
            l.querySelector(".pv-gutter").innerHTML = "";
            l.classList.remove("error");
        });
        threads.forEach(t => {
            if (t.hidden || t.line < 1 || t.line >= PIVOT_PROGRAM.length) return;
            const tok = document.createElement("span");
            tok.className = "pv-token" + (t.clone ? " clone" : "");
            tok.style.background = t.color;
            tok.textContent = t.label;
            lines[t.line - 1].querySelector(".pv-gutter").appendChild(tok);
            if (t.status === "error") lines[t.line - 1].classList.add("error");
        });
        s.threads.forEach(t => {
            if (t.status === "error") lines[5].classList.add("error");
        });

        // lanes
        s.threads.forEach(t => {
            const lane = section.querySelector(`.pv-lane[data-id="${t.id}"]`);
            lane.classList.toggle("hidden", !!t.hidden);
            const label = lane.querySelector(".pv-label");
            label.style.background = t.color;
            label.classList.toggle("clone", !!t.clone);
            label.innerHTML = t.label + (t.sub ? `<span class="pv-sub">${t.sub}</span>` : "");

            const status = lane.querySelector(".pv-status");
            status.className = "pv-status " + (t.status || "");
            status.textContent = { paused: "⏸", fail: "✗", error: "✗" }[t.status] || (t.line === 7 ? "✓" : "");

            lane.querySelector(".pv-info").textContent = t.info || "";

            const buf = lane.querySelector(".fifo-box.inner");
            buf.innerHTML = "";
            t.buf.forEach(([v, val]) => {
                const c = document.createElement("code");
                c.textContent = `⟨${v} = ${val}⟩`;
                buf.appendChild(c);
            });
            const prevT = prev && prev.threads.find(p => p.id === t.id);
            if (forward && prevT && t.buf.length > prevT.buf.length && buf.lastChild) kfHighlight(buf.lastChild);
        });

        // memory
        Object.entries(s.mem).forEach(([v, val]) => {
            const el = section.querySelector(`.pv-mem code[data-var="${v}"]`);
            el.textContent = `${v} = ${val}`;
            if (forward && prev && prev.mem[v] !== val) kfHighlight(el);
        });

        const note = section.querySelector(".pv-note");
        note.innerHTML = s.note || "";
        note.classList.toggle("big", !!s.noteBig);
    };
}

// ---------------------------------------------------------------------------
// Slide "Why is this hard?"

{
    const section = document.getElementById("pivot-hard");
    if (section) {
        const init = {
            mem: { x: 0, y: 0 },
            threads: [
                { id: "T1", label: "T1", color: "var(--t1)", line: 1, buf: [] },
                { id: "T2", label: "T2", color: "var(--t2)", line: 1, buf: [] },
                { id: "T3", label: "T3", color: "var(--t3)", line: 1, buf: [], hidden: true },
            ],
            note: "",
        };
        const frames = pvStory(init, [
            (w, t) => pvExec(w, "T1"),
            (w, t) => pvExec(w, "T1"),
            (w, t) => pvExec(w, "T1"),
            (w, t) => pvPropagate(w, "T1"),
            (w, t) => pvPropagate(w, "T1"),
            (w, t) => pvExec(w, "T2"),
            (w, t) => pvExec(w, "T2"),
            (w, t) => pvExec(w, "T2"),
            (w, t) => {
                pvPropagate(w, "T2");
                w.note = "T2 needs to read <code>x = 1</code> again, but it has been overwritten";
            },
            // lanes top to bottom = start order
            (w, t) => {
                t("T3").hidden = false;
                w.note = "start a new thread T3 <em>now</em>, to write <code>x = 1</code>?";
            },
            (w, t) => {
                pvExec(w, "T3");
                t("T3").status = "fail";
                w.note = "it reads <code>y = 1</code>: wrong branch";
            },
            (w, t) => {
                Object.assign(t("T3"), { line: 1, status: null });
                w.order = ["T1", "T3", "T2"];
                w.note = "start T3 <em>earlier</em>, before T2?";
            },
            (w, t) => {
                Object.assign(t("T3"), { line: 4, status: "fail", info: "reads y = 1" });
                w.note = "still the wrong branch · T2 would overwrite its <code>x = 1</code> anyway";
            },
            (w, t) => {
                Object.assign(t("T3"), { line: 1, status: null });
                w.order = ["T3", "T1", "T2"];
                w.note = "start T3 <em>first</em>?";
            },
            (w, t) => {
                Object.assign(t("T3"), { line: 7, status: null, info: "reads y = 0" });
                Object.assign(t("T1"), { line: 4, status: "fail", info: "reads y = 1" });
                w.note = "now T1 takes the wrong branch · T2 still overwrites <code>x = 1</code>";
            },
            (w, t) => {
                w.note = "T3 must run <em>alongside T1</em> and <em>wait</em> until T2 needs <code>x = 1</code>";
                w.noteBig = true;
            },
        ]);
        pvBuild(section, init.threads);
        keyframes(section, frames.length, pvRender(section, frames));
    }
}

// ---------------------------------------------------------------------------
// Slide "Clones"

{
    const section = document.getElementById("pivot-clones");
    if (section) {
        const init = {
            mem: { x: 0, y: 0 },
            threads: [
                { id: "T1", label: "T1", color: "var(--t1)", line: 1, buf: [] },
                { id: "C", label: "T1′", sub: "clone", color: "var(--t1)", clone: true, line: 1, buf: [] },
                { id: "T2", label: "T2", color: "var(--t2)", line: 1, buf: [] },
            ],
            note: "",
        };
        const both = f => (w, t) => { f(w, "T1"); f(w, "C"); w.note = "the clone T1′ copies every step of T1"; };
        const frames = pvStory(init, [
            both(pvExec),
            both(pvExec),
            both(pvExec),
            both(pvPropagate),
            (w, t) => {
                pvPropagate(w, "T1");
                t("C").status = "paused";
                w.note = "T1′ pauses with <code>⟨x = 1⟩</code> at the head of its buffer";
            },
            (w, t) => pvExec(w, "T2"),
            (w, t) => pvExec(w, "T2"),
            (w, t) => pvExec(w, "T2"),
            (w, t) => {
                pvPropagate(w, "T2");
                w.note = "<code>x = 1</code> is overwritten …";
            },
            (w, t) => {
                pvPropagate(w, "C");
                t("C").status = null;
                w.note = "… and T1′ makes it available again";
            },
            (w, t) => {
                pvExec(w, "T2");
                w.note = "the assertion fails";
            },
            (w, t) => {
                w.note = "Once a write has reached memory,<br>it can be made available again, at any time.";
                w.noteBig = true;
            },
        ]);
        pvBuild(section, init.threads);
        keyframes(section, frames.length, pvRender(section, frames));
    }
}

// ---------------------------------------------------------------------------
// RDMA example execution (ported from animateRDMA of the CAV version)

{
    const section = document.getElementById("rdma-example");
    if (section) {
        const lines = section.querySelectorAll(".code>div");
        const buffers = section.querySelectorAll(".fifo-box.inner");
        const vars = {};
        section.querySelectorAll(".straight code").forEach(c => (vars[c.id.replace("var-", "")] = c));
        const seq = section.querySelector("#event-sequence");

        const get = `⟨${lines[0].innerHTML}⟩`;
        const put = `⟨${lines[1].innerHTML}⟩`;
        const put2 = put.replace(":= x", ":= 2");
        const init = { active: 0, buf: [[], [], []], mem: { x: 1, y: 0, z: 0, w: 1 }, seq: [] };
        const frames = [init];
        const step = f => {
            const s = pvClone(frames[frames.length - 1]);
            f(s);
            frames.push(s);
        };
        step(s => { s.active = 1; s.buf[0].push(get); });
        step(s => { s.buf[0].shift(); s.buf[1].push(get); });
        step(s => { s.buf[1].shift(); s.buf[2].push("⟨y = 1⟩"); s.seq.push("R(w, 1)"); });
        step(s => { s.active = 2; s.buf[0].push(put); });
        step(s => { s.active = -1; s.mem.x = 2; s.seq.push("W(x, 2)"); });
        step(s => { s.buf[0].shift(); s.buf[1].push(put2); s.seq.push("R(x, 2)"); });
        step(s => { s.buf[1].shift(); s.mem.z = 2; s.seq.push("W(z, 2)"); });
        step(s => { s.buf[2].shift(); s.mem.y = 1; s.seq.push("W(y, 1)"); });

        keyframes(section, frames.length, (k, last) => {
            const s = frames[k];
            const prev = last >= 0 ? frames[last] : null;
            const forward = last >= 0 && k === last + 1;
            lines.forEach((l, i) => l.classList.toggle("active", i === s.active));
            s.buf.forEach((items, i) => {
                buffers[i].innerHTML = "";
                items.forEach(t => {
                    const c = document.createElement("code");
                    c.innerHTML = t;
                    buffers[i].appendChild(c);
                });
                if (forward && items.length > prev.buf[i].length) kfHighlight(buffers[i].lastChild);
            });
            Object.entries(s.mem).forEach(([v, val]) => {
                vars[v].textContent = `${v} = ${val}`;
                if (forward && prev.mem[v] !== val) kfHighlight(vars[v]);
            });
            seq.innerHTML = "";
            s.seq.forEach(t => {
                const c = document.createElement("code");
                c.textContent = t;
                seq.appendChild(c);
            });
            if (forward && s.seq.length > prev.seq.length) kfHighlight(seq.lastChild);
        });
    }
}

// ---------------------------------------------------------------------------
// RDMA data flow slides (from the Aarhus version)

// Positions are kept in container units (--x, --y, see defence.css), so they are
// resolved when the slide is laid out. Computed pixel values would be wrong while
// the slide is hidden, which is when keyframe 0 is first rendered.
function dfMoveTo(element, to) {
    const style = window.getComputedStyle(to);
    const x = style.getPropertyValue("--x").trim(), y = style.getPropertyValue("--y").trim();
    element.style.transform = `translateX(${x}) translateY(${y})`;
}

for (const [id, steps] of [
    ["classical-data-flow", [["file1", "file2"], ["file2", "file3"], ["file3", "file4"]]],
    ["rdma-data-flow", [["file1", "file4"]]],
]) {
    const section = document.getElementById(id);
    if (!section) continue;
    // keyframe k: files steps[0..k-1][0] visible, file0 at steps[k-1][1] (or file1)
    keyframes(section, steps.length + 1, k => {
        const files = {};
        section.querySelectorAll(".file").forEach(f => (files[f.id] = f));
        Object.values(files).forEach(f => { if (f.id !== "file0") f.style.display = "none"; });
        for (let i = 0; i < k; i++) files[steps[i][0]].style.display = "inherit";
        dfMoveTo(files.file0, files[k === 0 ? "file1" : steps[k - 1][1]]);
    });
}
