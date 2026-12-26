// One picture of somebody, for the list of characters. Not part of a film: server/cartoon3d.ts puts it together.
import * as THREE from "three";
import { makeLook } from "./look";
import { actor } from "./who";
import { WHO } from "./whose";
const W = 720, H = 1000, gl = document.createElement("canvas"); gl.width = W; gl.height = H;
const renderer = new THREE.WebGLRenderer({ canvas: gl, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(W, H, false);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 900), look = makeLook(renderer, scene, cam, W, H);
scene.background = new THREE.Color("#bfe3ee");
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#9fcf74", roughness: 0.9 })); floor.receiveShadow = true; scene.add(floor); scene.fog = new THREE.Fog("#bfe3ee", 12, 34);
const one = actor(WHO, 1.7); one.pose({ right: [0.7, 2.2, 0.2], left: [-0.5, 1.12, 0.12], tip: 0.05, eyes: "open", mouth: "grin" }); one.root.rotation.y = 0.18; scene.add(one.root);
const box = new THREE.Box3().setFromObject(one.root), high = Math.min(2.6, box.max.y), d = (high * 1.16) / (2 * Math.tan((15 * Math.PI) / 180));
cam.position.set(0, high * 0.6, d); cam.lookAt(0, high * 0.5, 0); cam.updateProjectionMatrix(); scene.updateMatrixWorld(true);
look.draw(new THREE.Vector3(0, high / 2, 0), 0); look.draw(new THREE.Vector3(0, high / 2, 0), 0);
(window as unknown as { shot: string }).shot = gl.toDataURL("image/png");
