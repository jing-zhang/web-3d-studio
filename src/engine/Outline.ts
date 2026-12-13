/** Selection highlight: render a mask of selected meshes, then draw its edge in orange. */
import * as THREE from 'three';

export class Outline {
  private target = new THREE.WebGLRenderTarget(1, 1);
  private scene = new THREE.Scene();
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private active = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  private other = new THREE.MeshBasicMaterial({ color: 0x808080, side: THREE.DoubleSide });
  private size = new THREE.Vector2();

  constructor() {
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        transparent: true, depthTest: false, depthWrite: false,
        uniforms: { mask: { value: this.target.texture }, texel: { value: new THREE.Vector2() } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform sampler2D mask; uniform vec2 texel; varying vec2 vUv;
          void main(){
            float c = texture2D(mask, vUv).r;
            float m = 0.0;
            for (int i = 0; i < 8; i++) {
              float a = float(i) * 0.785398;
              m = max(m, texture2D(mask, vUv + vec2(cos(a), sin(a)) * texel).r);
            }
            if (m - c < 0.1) discard;
            gl_FragColor = vec4(m > 0.6 ? vec3(1.0, 0.65, 0.18) : vec3(0.88, 0.36, 0.06), 1.0);
          }`,
      }),
    );
    this.scene.add(this.quad);
  }

  render(r: THREE.WebGLRenderer, camera: THREE.Camera, items: { object: THREE.Object3D; active: boolean }[], rect: { x: number; y: number; w: number; h: number }, height: number) {
    if (!items.length) return;
    r.getDrawingBufferSize(this.size);
    const ratio = r.getPixelRatio();
    const w = Math.max(1, Math.round(rect.w * ratio)), h = Math.max(1, Math.round(rect.h * ratio));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    this.quad.material.uniforms.texel.value.set((2 * ratio) / w, (2 * ratio) / h);

    const mask = new THREE.Scene();
    for (const { object, active } of items) {
      object.updateWorldMatrix(true, true);
      object.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        const copy = new THREE.Mesh(m.geometry, active ? this.active : this.other);
        copy.matrixAutoUpdate = false;
        copy.matrixWorldAutoUpdate = false;
        copy.matrixWorld.copy(m.matrixWorld);
        copy.frustumCulled = false;
        mask.add(copy);
      });
    }
    const color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    const scissor = r.getScissorTest();
    r.setScissorTest(false);
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(mask, camera);
    r.setRenderTarget(null);
    r.setClearColor(color, alpha);
    r.setScissorTest(scissor);
    r.setViewport(rect.x, height - rect.y - rect.h, rect.w, rect.h);
    r.autoClear = false;
    r.render(this.scene, this.cam);
    r.autoClear = true;
  }
}
