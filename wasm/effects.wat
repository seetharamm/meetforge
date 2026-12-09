;; Video effects on RGBA frames. JS owns the memory layout:
;; frame at offset p (w*h*4 bytes); blur scratch buffer at offset q (same size).
(module
  (memory (export "memory") 1)

  (func $clamp255 (param $v i32) (result i32)
    (select (i32.const 255) (select (i32.const 0) (local.get $v) (i32.lt_s (local.get $v) (i32.const 0)))
      (i32.gt_s (local.get $v) (i32.const 255))))

  (func (export "grayscale") (param $p i32) (param $n i32)
    (local $i i32) (local $g i32)
    (loop $l
      (local.set $g (i32.shr_u (i32.add (i32.add
        (i32.mul (i32.load8_u (local.get $p)) (i32.const 77))
        (i32.mul (i32.load8_u offset=1 (local.get $p)) (i32.const 150)))
        (i32.mul (i32.load8_u offset=2 (local.get $p)) (i32.const 29))) (i32.const 8)))
      (i32.store8 (local.get $p) (local.get $g))
      (i32.store8 offset=1 (local.get $p) (local.get $g))
      (i32.store8 offset=2 (local.get $p) (local.get $g))
      (local.set $p (i32.add (local.get $p) (i32.const 4)))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $l (i32.lt_u (local.get $i) (local.get $n)))))

  (func (export "sepia") (param $p i32) (param $n i32)
    (local $i i32) (local $r i32) (local $g i32) (local $b i32)
    (loop $l
      (local.set $r (i32.load8_u (local.get $p)))
      (local.set $g (i32.load8_u offset=1 (local.get $p)))
      (local.set $b (i32.load8_u offset=2 (local.get $p)))
      (i32.store8 (local.get $p) (call $clamp255 (i32.shr_u (i32.add (i32.add
        (i32.mul (local.get $r) (i32.const 100)) (i32.mul (local.get $g) (i32.const 196)))
        (i32.mul (local.get $b) (i32.const 48))) (i32.const 8))))
      (i32.store8 offset=1 (local.get $p) (call $clamp255 (i32.shr_u (i32.add (i32.add
        (i32.mul (local.get $r) (i32.const 89)) (i32.mul (local.get $g) (i32.const 175)))
        (i32.mul (local.get $b) (i32.const 43))) (i32.const 8))))
      (i32.store8 offset=2 (local.get $p) (call $clamp255 (i32.shr_u (i32.add (i32.add
        (i32.mul (local.get $r) (i32.const 69)) (i32.mul (local.get $g) (i32.const 137)))
        (i32.mul (local.get $b) (i32.const 33))) (i32.const 8))))
      (local.set $p (i32.add (local.get $p) (i32.const 4)))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $l (i32.lt_u (local.get $i) (local.get $n)))))

  (func (export "invert") (param $p i32) (param $n i32)
    (local $i i32)
    (loop $l
      (i32.store8 (local.get $p) (i32.sub (i32.const 255) (i32.load8_u (local.get $p))))
      (i32.store8 offset=1 (local.get $p) (i32.sub (i32.const 255) (i32.load8_u offset=1 (local.get $p))))
      (i32.store8 offset=2 (local.get $p) (i32.sub (i32.const 255) (i32.load8_u offset=2 (local.get $p))))
      (local.set $p (i32.add (local.get $p) (i32.const 4)))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $l (i32.lt_u (local.get $i) (local.get $n)))))

  ;; delta in [-255,255]
  (func (export "brightness") (param $p i32) (param $n i32) (param $d i32)
    (local $i i32)
    (loop $l
      (i32.store8 (local.get $p) (call $clamp255 (i32.add (i32.load8_u (local.get $p)) (local.get $d))))
      (i32.store8 offset=1 (local.get $p) (call $clamp255 (i32.add (i32.load8_u offset=1 (local.get $p)) (local.get $d))))
      (i32.store8 offset=2 (local.get $p) (call $clamp255 (i32.add (i32.load8_u offset=2 (local.get $p)) (local.get $d))))
      (local.set $p (i32.add (local.get $p) (i32.const 4)))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $l (i32.lt_u (local.get $i) (local.get $n)))))

  ;; one separable box-blur pass. Generic over direction via strides (bytes).
  (func $pass (param $src i32) (param $dst i32) (param $lines i32) (param $len i32)
              (param $pix i32) (param $line i32) (param $r i32)
    (local $ln i32) (local $x i32) (local $k i32) (local $c i32) (local $xi i32)
    (local $base i32) (local $sum i32) (local $cnt i32)
    (local.set $cnt (i32.add (i32.mul (local.get $r) (i32.const 2)) (i32.const 1)))
    (loop $L
      (local.set $base (i32.mul (local.get $ln) (local.get $line)))
      (local.set $x (i32.const 0))
      (loop $X
        (local.set $c (i32.const 0))
        (loop $C
          (local.set $sum (i32.const 0))
          (local.set $k (i32.sub (i32.const 0) (local.get $r)))
          (loop $K
            (local.set $xi (i32.add (local.get $x) (local.get $k)))
            (local.set $xi (select (i32.const 0) (local.get $xi) (i32.lt_s (local.get $xi) (i32.const 0))))
            (local.set $xi (select (i32.sub (local.get $len) (i32.const 1)) (local.get $xi)
              (i32.ge_s (local.get $xi) (local.get $len))))
            (local.set $sum (i32.add (local.get $sum) (i32.load8_u
              (i32.add (i32.add (local.get $src) (local.get $base))
                (i32.add (i32.mul (local.get $xi) (local.get $pix)) (local.get $c))))))
            (local.set $k (i32.add (local.get $k) (i32.const 1)))
            (br_if $K (i32.le_s (local.get $k) (local.get $r))))
          (i32.store8 (i32.add (i32.add (local.get $dst) (local.get $base))
              (i32.add (i32.mul (local.get $x) (local.get $pix)) (local.get $c)))
            (i32.div_u (local.get $sum) (local.get $cnt)))
          (local.set $c (i32.add (local.get $c) (i32.const 1)))
          (br_if $C (i32.lt_u (local.get $c) (i32.const 3))))
        (i32.store8 offset=3 (i32.add (i32.add (local.get $dst) (local.get $base))
            (i32.mul (local.get $x) (local.get $pix))) (i32.const 255))
        (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br_if $X (i32.lt_u (local.get $x) (local.get $len))))
      (local.set $ln (i32.add (local.get $ln) (i32.const 1)))
      (br_if $L (i32.lt_u (local.get $ln) (local.get $lines)))))

  ;; blurs frame at p in place, using scratch at q
  (func (export "blur") (param $p i32) (param $q i32) (param $w i32) (param $h i32) (param $r i32)
    (call $pass (local.get $p) (local.get $q) (local.get $h) (local.get $w)
      (i32.const 4) (i32.mul (local.get $w) (i32.const 4)) (local.get $r))
    (call $pass (local.get $q) (local.get $p) (local.get $w) (local.get $h)
      (i32.mul (local.get $w) (i32.const 4)) (i32.const 4) (local.get $r)))

  ;; average luma of a frame, 0..255
  (func (export "avgLuma") (param $p i32) (param $n i32) (result i32)
    (local $i i32) (local $s i64)
    (loop $l
      (local.set $s (i64.add (local.get $s) (i64.extend_i32_u (i32.shr_u (i32.add (i32.add
        (i32.mul (i32.load8_u (local.get $p)) (i32.const 77))
        (i32.mul (i32.load8_u offset=1 (local.get $p)) (i32.const 150)))
        (i32.mul (i32.load8_u offset=2 (local.get $p)) (i32.const 29))) (i32.const 8)))))
      (local.set $p (i32.add (local.get $p) (i32.const 4)))
      (local.set $i (i32.add (local.get $i) (i32.const 4)))
      (br_if $l (i32.lt_u (local.get $i) (local.get $n))))
    (i32.wrap_i64 (i64.div_u (local.get $s) (i64.extend_i32_u (i32.shr_u (local.get $n) (i32.const 2))))))
)
