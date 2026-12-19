import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// 入口字樣可能直接建在幾何上。更新模型時須先檢視日夜近景，再更新已確認的面數。
for (const [scene, triangles] of [['garden', 492420], ['water', 176004]]) {
  test(`公開模型 ${scene} 使用匿名場景、自含素材與可解碼的幾何資料`, async () => {
    const file = await readFile(new URL(`../../src/model/${scene}/scene.glb`, import.meta.url));
    assert.equal(file.toString('ascii', 0, 4), 'glTF');
    assert.equal(file.readUInt32LE(8), file.length);
    const end = 20 + file.readUInt32LE(12);
    const doc = JSON.parse(file.toString('utf8', 20, end));
    assert.deepEqual(doc.asset, { version: '2.0' });
    assert.equal(doc.scenes.length, 1);
    assert.equal(doc.scenes[0].name, undefined);
    assert.deepEqual(Object.keys(doc.scenes[0].extras || {}), scene === 'water' ? ['creekBank'] : []);
    assert.ok([...doc.buffers, ...doc.images].every(item => !item.uri));
    for (const material of doc.materials) {
      assert.ok(Object.keys(material.extras || {}).every(key => key === 'nightGlow'));
    }
    const primitives = doc.meshes.flatMap(mesh => mesh.primitives);
    assert.equal(primitives.reduce((sum, p) => sum + doc.accessors[p.indices].count, 0), triangles * 3);

    await MeshoptDecoder.ready;
    const bin = file.subarray(end + 8);
    for (const accessor of doc.accessors) {
      const view = doc.bufferViews[accessor.bufferView];
      const packed = view.extensions.EXT_meshopt_compression;
      const { byteOffset, byteLength, count, byteStride, mode } = packed;
      assert.equal(count, accessor.count);
      assert.equal(count * byteStride, view.byteLength);
      MeshoptDecoder.decodeGltfBuffer(new Uint8Array(view.byteLength), count, byteStride,
        bin.subarray(byteOffset, byteOffset + byteLength), mode);
    }
  });
}
